/* ─────────────────────────────────
   AI-клиент. Браузер НЕ обращается к нейросети напрямую и НЕ знает провайдера/ключ/модели.
   Всё идёт через наш бэкенд-прокси POST /api/ai/run:
   • ключ Zveno, URL и модели — только на сервере;
   • списание звёзд — по этапам, на сервере, ТОЛЬКО при успешной генерации этапа.
   Здесь остаётся лишь сборка промптов и разбор ответа.
───────────────────────────────── */
import { loadSettings } from '@/workspace/settings'
import { serverConfig } from '@/lib/config'
import { api, syncBalance, getToken } from '@/lib/auth'
import { maxVariantsForModel } from '@/admin/models'
import { refAnalysisPrompt } from '@/workspace/tools'

// доступна ли генерация (ключ есть на сервере) — флаг из публичного конфига
export const hasAIKey = () => serverConfig().aiEnabled !== false

/* Сообщить о клиентском сбое в журнал ошибок (админ-вкладка «Ошибки»). Тихо, не влияет на UX. */
export async function logClientError(scope: string, stage: string, kind: string, message: string, detail?: string): Promise<void> {
  try { await api('/errors', { method: 'POST', body: JSON.stringify({ scope, stage, kind, message, detail }) }) } catch { /* журнал не критичен */ }
}

/* Контекст списания: за какой инструмент/этап и сколько ★.
   Сервер спишет cost ТОЛЬКО если генерация этапа удалась. cost 0 → бесплатный этап. */
export interface AIBill { toolId: string; stageId?: string; cost: number; toolName: string; kind?: 'image' | 'text' }

/* Язык генерируемого контента (инфографика и полная карточка). */
export type Lang = 'ru' | 'en' | 'zh' | 'fr'
const LANG_RU: Record<Lang, string> = { ru: 'русском', en: 'английском (English)', zh: 'китайском (中文)', fr: 'французском (français)' }
/* короткое название языка для подстановки в промпт изображения */
export const langLabel = (l: Lang = 'ru') => ({ ru: 'русском', en: 'английском', zh: 'китайском', fr: 'французском' }[l] || 'русском')
/* директива языка вывода — добавляется в system; приоритетнее «на русском» внутри шаблона */
export const langClause = (l: Lang = 'ru') => ` ЯЗЫК ВСЕГО ВЫВОДА — СТРОГО ${LANG_RU[l] || LANG_RU.ru} (это указание о языке приоритетнее любых других в этом промпте).`

/* ── Анти-абуз бесплатных обращений к нейросети ──
   Бесплатные (cost 0) фичи (определение товара, характеристики, AI-идея) стоят НАМ денег
   у провайдера. Ограничиваем их на СЕАНС (вкладку): не больше FREE_LIMIT на действие.
   Сбрасывается только при перезагрузке страницы. Платные вызовы (cost>0) не лимитируются.
   Пользователю лимит не показываем — просто на превышении бросаем ошибку (фича тихо
   перестаёт срабатывать, шаги можно заполнить вручную). */
const FREE_LIMIT = 3
const freeUses: Record<string, number> = {}
export class FreeLimitError extends Error { code = 'FREE_LIMIT'; constructor() { super('FREE_LIMIT'); this.name = 'FreeLimitError' } }
function guardFree(action: string, bill?: AIBill): void {
  const isFree = !bill || !bill.cost || bill.cost <= 0
  if (!isFree) return // платный этап — без лимита
  const key = `${action}:${bill?.toolId || '-'}`
  const n = freeUses[key] ?? 0
  if (n >= FREE_LIMIT) throw new FreeLimitError()
  freeUses[key] = n + 1
}

/* Конфиг генераций: серверный (общий) → localStorage админа → дефолт.
   Модель НЕ выбирается на клиенте — её определяет сервер. Здесь только стоимость/промпты. */
export const toolCost = (toolId: string, fb: number): number => {
  const srv = serverConfig().toolCost?.[toolId]
  if (typeof srv === 'number' && srv >= 0) return srv
  const c = loadSettings().toolCost?.[toolId]
  return typeof c === 'number' && c >= 0 ? c : fb
}

/* Активная модель генерации изображений для инструмента — как её выберет сервер:
   toolModels[toolId] → глобальная models.image → дефолт. Серверный конфиг приоритетнее. */
const activeImageModel = (toolId: string): string => {
  const srv = serverConfig(), ls = loadSettings()
  return srv.toolModels?.[toolId] || ls.toolModels?.[toolId]
    || srv.models?.image || ls.models?.image
    || 'google/gemini-3.1-flash-image-preview'
}

/* Сколько вариантов за один запуск доступно для инструмента — зависит от выбранной в админке модели. */
export const maxVariantsForTool = (toolId: string): number => maxVariantsForModel(activeImageModel(toolId))

// промпт этапа (detect/seo/idea/info/detail) — серверный конфиг → дефолт. Промпты не секретны.
const stageCfg = (id: string) => serverConfig().stages?.[id] ?? loadSettings().stages?.[id]
export const stagePrompt = (id: string, fb: string): string => { const p = stageCfg(id)?.prompt; return p && p.trim() ? p : fb }

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
type Content = string | Part[]
interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: Content }
type AIKind = 'vision' | 'text' | 'image'

interface RunOpts { kind: AIKind; messages: ChatMsg[]; modalities?: string[]; maxTokens?: number; temperature?: number; stageId?: string; bill?: AIBill; quality?: string }

/* единственная точка сетевого вызова — наш сервер. Никаких ключей/провайдера на клиенте. */
async function run(o: RunOpts): Promise<{ content: string; image: string | null }> {
  const r = await api<{ content: string; image: string | null; balance?: number }>('/ai/run', {
    method: 'POST',
    body: JSON.stringify({
      kind: o.kind,
      toolId: o.bill?.toolId || '',
      stageId: o.stageId || '',               // для выбора модели на сервере
      toolName: o.bill?.toolName || '',
      opKind: o.bill?.kind || (o.kind === 'image' ? 'image' : 'text'),
      quality: o.quality,                      // 1k/2k/4k — сервер по нему выбирает модель (4k → Pro)
      cost: o.bill?.cost ?? 0,                 // сколько списать при успехе (0 = бесплатно)
      modalities: o.modalities,
      max_tokens: o.maxTokens,
      temperature: o.temperature,
      messages: o.messages,
    }),
  })
  if (typeof r.balance === 'number') syncBalance(r.balance)
  return { content: r.content || '', image: r.image ?? null }
}

async function chat(messages: ChatMsg[], opts: { kind?: AIKind; maxTokens?: number; temperature?: number; stageId?: string; bill?: AIBill } = {}): Promise<string> {
  const r = await run({ kind: opts.kind ?? 'vision', messages, maxTokens: opts.maxTokens, temperature: opts.temperature, stageId: opts.stageId, bill: opts.bill })
  return r.content
}

function extractJson(raw: string): unknown {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  const match = cleaned.match(/\{[\s\S]*\}/)
  return JSON.parse(match ? match[0] : cleaned)
}

/* ── Страховка пользовательских полей ──
   В поля интерфейса (характеристики, «О чём рассказать», AI-идея) НИКОГДА не должен попадать
   сырой JSON — обрыв ответа или непослушная модель (замечено на телефонах). Правила:
   markdown-заборы вырезаются; текст, похожий на JSON, парсится и из него достаются строковые
   значения; непарсящийся JSON-огрызок отбрасывается целиком (лучше пусто, чем каша). */
export function plainText(raw: unknown): string {
  let t = String(raw ?? '').replace(/```[a-z]*/gi, '').trim()
  if (/^[{[]/.test(t)) {
    try {
      const strings: string[] = []
      const walk = (x: unknown): void => {
        if (typeof x === 'string' || typeof x === 'number') { const s = String(x).trim(); if (s) strings.push(s) }
        else if (Array.isArray(x)) x.forEach(walk)
        else if (x && typeof x === 'object') Object.values(x).forEach(walk)
      }
      walk(JSON.parse(t))
      t = strings.join('\n')
    } catch { return '' }
  }
  return t.trim()
}
/* короткое значение поля: одна строка, без огрызков разметки и кавычек по краям */
const plainField = (v: unknown): string => plainText(v).replace(/\s+/g, ' ').replace(/^["'«{[]+|["'»}\]]+$/g, '').trim()

/* ── Генерация текста ── */
export async function generateText(system: string, user: string, opts: { maxTokens?: number; temperature?: number; stageId?: string; bill?: AIBill } = {}): Promise<string> {
  const out = await chat([{ role: 'system', content: system }, { role: 'user', content: user }], { kind: 'text', maxTokens: opts.maxTokens, temperature: opts.temperature, stageId: opts.stageId, bill: opts.bill })
  return out.trim()
}

/* ── Генерация / редактирование изображения ──
   gen.quality (1k/2k/4k) → сервер выбирает модель (4k = Nano Banana Pro). Соотношение сторон
   задаётся текстом промпта (провайдер игнорирует структурный размер). */
export async function generateImage(prompt: string, inputImages: string[] = [], bill?: AIBill, gen?: { quality?: string }): Promise<string> {
  const content: Part[] = [{ type: 'text', text: prompt }, ...inputImages.map((url) => ({ type: 'image_url' as const, image_url: { url } }))]
  const r = await run({ kind: 'image', modalities: ['image', 'text'], messages: [{ role: 'user', content }], stageId: bill?.stageId, bill, quality: gen?.quality })
  if (!r.image) { logClientError(bill?.toolId || '-', bill?.stageId || 'generate', 'image', 'Модель не вернула изображение', (r.content || '').slice(0, 200)); throw new Error('NO_IMAGE') }
  return r.image
}

/* ── Анализ референса (запрос №1 из двух): промт «Анализ» из админки + фото референса
   (если загружен) → текстовый ответ. У tool-1 ответ — ГОТОВЫЙ промт генерации (запрос №2
   уходит с ним и фото товара); у остальных инструментов — описание стиля, подмешиваемое
   в шаблон. Бесплатный этап (cost 0, антифрод серверный). guard:false — пропустить клиентский
   лимит бесплатных вызовов, когда анализ является обязательной частью платной генерации. */
export async function analyzeReference(refImage: string | null, toolId: string, bill?: AIBill, opts: { guard?: boolean } = {}): Promise<string> {
  if (opts.guard !== false) guardFree('refanalysis', bill)
  const parts: Part[] = [{ type: 'text', text: refImage ? 'Дизайн-референс приложен изображением. Выполни инструкцию системного промта.' : 'Референс не загружен. Выполни инструкцию системного промта без референса.' }]
  if (refImage) parts.push({ type: 'image_url', image_url: { url: refImage } })
  const out = await chat(
    [
      { role: 'system', content: refAnalysisPrompt(toolId) },
      { role: 'user', content: parts },
    ],
    { kind: 'vision', stageId: 'refanalysis', maxTokens: 1500, bill: bill ?? { toolId, stageId: 'refanalysis', cost: 0, toolName: 'Анализ референса', kind: 'text' } },
  )
  return plainText(out)
}

/* ── Видео-генерация (tool-5): асинхронные задачи Zveno через наш сервер ── */
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'
export interface VideoJob { id: string; cost: number; model: string }
export interface VideoState { status: string; url?: string; cost?: number; costRub?: number | null; balance?: number; message?: string }
/** Сабмит видео-задачи: цена считается на сервере (этап tool-5:generate, 10 c — ×2). */
export const createVideo = (args: { prompt: string; image?: string | null; duration: number; aspect: string }) =>
  api<VideoJob>('/ai/video', { method: 'POST', body: JSON.stringify(args) })
/** Статус задачи; при completed сервер списывает ★ и отдаёт url контента. */
export const videoStatus = (id: string) => api<VideoState>(`/ai/video/${id}`)
/** Абсолютный URL mp4 с токеном в query — для <video src> и скачивания (тег не умеет заголовки). */
export const videoContentUrl = (path: string) =>
  `${API_BASE.replace(/\/api$/, '')}${path.startsWith('/api') ? path : `/api${path}`}?t=${encodeURIComponent(getToken() || '')}`

/* ── Полное определение товара (vision) ── */
export interface ProductSpec { label: string; value: string }
export interface ProductDetails { category: string; type: string; specs: ProductSpec[]; advantages: string[] }

export const SYSTEM_DETECT =
  'Ты товаровед маркетплейсов (Wildberries, Ozon). На фото — реальный ФИЗИЧЕСКИЙ ТОВАР для продажи. Определи именно сам товар (предмет/вещь), а НЕ интерфейс, приложение, сайт, упаковку или фон. Если это скриншот — определи товар, изображённый внутри. Верни СТРОГО JSON без markdown: { "category": "категория товара", "type": "конкретное название товара", "specs": [{"label":"...","value":"..."} — 6-9 правдоподобных характеристик именно этого товара], "advantages": ["преимущество1","преимущество2","преимущество3","преимущество4"] }. ВСЕ значения строго НА РУССКОМ ЯЗЫКЕ. Без пояснений.'

export async function detectProduct(dataUrl: string, bill?: AIBill): Promise<ProductDetails> {
  guardFree('detect', bill)
  const content = await chat(
    [
      { role: 'system', content: stagePrompt('detect', SYSTEM_DETECT) },
      { role: 'user', content: [{ type: 'text', text: 'Определи именно физический товар на фото, его характеристики и преимущества.' }, { type: 'image_url', image_url: { url: dataUrl } }] },
    ],
    { kind: 'vision', stageId: 'detect', maxTokens: 1500, bill }, // запас под reasoning-модели (3.5-flash и т.п.)
  )
  const p = extractJson(content) as { category?: string; type?: string; specs?: unknown; advantages?: unknown }
  const specs = Array.isArray(p.specs)
    ? (p.specs as Array<{ label?: unknown; value?: unknown }>).slice(0, 10).map((x) => ({ label: String(x.label ?? ''), value: String(x.value ?? '') })).filter((x) => x.label)
    : []
  const advantages = Array.isArray(p.advantages) ? (p.advantages as unknown[]).slice(0, 6).map((a) => String(a)) : []
  return { category: String(p.category ?? ''), type: String(p.type ?? ''), specs, advantages }
}

/* ── Пасс 1: быстрая общая классификация (только категория + тип) ── */
export const SYSTEM_GENERAL =
  'Ты товаровед маркетплейсов (Wildberries, Ozon). На фото — реальный физический товар. Определи ТОЛЬКО общую классификацию, без подробных характеристик. Верни СТРОГО JSON без markdown: { "category": "широкая категория товара", "type": "конкретное название товара" }. Строго НА РУССКОМ, без пояснений.'

export async function detectGeneral(images: string[], bill?: AIBill): Promise<{ category: string; type: string }> {
  const imgs = images.filter(Boolean).slice(0, 4)
  if (!imgs.length) return { category: '', type: '' }
  guardFree('detect', bill)
  let content = ''
  try {
    content = await chat(
      [
        { role: 'system', content: stagePrompt('detect', SYSTEM_GENERAL) },
        { role: 'user', content: [{ type: 'text', text: 'Определи категорию и точное название физического товара на фото.' }, ...imgs.map((u) => ({ type: 'image_url' as const, image_url: { url: u } }))] },
      ],
      { kind: 'vision', stageId: 'detect', maxTokens: 1500, bill }, // запас под reasoning-модели (3.5-flash и т.п.)
    )
    const p = extractJson(content) as { category?: string; type?: string }
    const r = { category: plainField(p.category ?? ''), type: plainField(p.type ?? '') }
    if (!r.category && !r.type) logClientError(bill?.toolId || '-', 'detect', 'vision', 'Определение вернуло пустой результат', content.slice(0, 200))
    return r
  } catch (e) {
    logClientError(bill?.toolId || '-', 'detect', 'vision', `Определение не удалось: ${(e as Error)?.message || 'ошибка'}`, content.slice(0, 200))
    throw e
  }
}

/* ── Этап «Характеристики»: подробный разбор товара по фото + уточнениям пользователя.
   Режимо-независим — только характеристики/преимущества/описание. Референс (Photo 2) здесь
   НЕ анализируется в текст: он уходит в генерацию как изображение (этап 3). */
export interface DetailedAnalysis { specs: ProductSpec[]; advantages: string[]; description: string }
export const SYSTEM_DETAILED =
  'Ты товаровед и копирайтер маркетплейсов (Wildberries, Ozon). Тебе дают фото товара (Photo 1) и уточнённые пользователем категорию, тип и пожелания. На основе ВСЕХ фото и этих данных составь подробную карточку именно этого товара. Верни СТРОГО JSON без markdown: { "specs": [{"label":"параметр","value":"значение"} — 6-10 правдоподобных характеристик именно этого товара], "advantages": ["преимущество1","преимущество2","преимущество3","преимущество4"], "description": "подробное продающее описание товара на 400-700 символов" }. Обязательно учитывай пожелания пользователя. ВСЕ значения строго НА РУССКОМ.'

export async function analyzeDetailed(images: string[], ctx: { category: string; type: string; wishes?: string }, bill?: AIBill, lang: Lang = 'ru'): Promise<DetailedAnalysis> {
  guardFree('detail', bill)
  const imgs = images.filter(Boolean).slice(0, 6)
  const fillAnalysis = (t: string) => t
    .replace(/\{category\}/g, ctx.category || '')
    .replace(/\{type\}/g, ctx.type || ctx.category || 'товар')
    .replace(/\{wishes\}/g, (ctx.wishes || '').trim() || '—')
  const system = fillAnalysis(stagePrompt('detail', SYSTEM_DETAILED)) + langClause(lang)
  const userText = `Товар: ${ctx.type || ctx.category || 'товар'}. Категория: ${ctx.category || '—'}.${ctx.wishes && ctx.wishes.trim() ? ` Пожелания пользователя: ${ctx.wishes.trim()}.` : ''} Составь подробные характеристики, преимущества и описание на основе всех фото.`
  let content = ''
  try {
    content = await chat(
      [
        { role: 'system', content: system },
        { role: 'user', content: [{ type: 'text', text: userText }, ...imgs.map((u) => ({ type: 'image_url' as const, image_url: { url: u } }))] },
      ],
      { kind: 'vision', stageId: 'detail', maxTokens: 1800, bill },
    )
    const p = extractJson(content) as { specs?: unknown; advantages?: unknown; description?: unknown }
    const specs = Array.isArray(p.specs)
      ? (p.specs as Array<{ label?: unknown; value?: unknown }>).slice(0, 12).map((x) => ({ label: plainField(x.label), value: plainField(x.value) })).filter((x) => x.label)
      : []
    const advantages = Array.isArray(p.advantages) ? (p.advantages as unknown[]).slice(0, 6).map(plainField).filter(Boolean) : []
    return { specs, advantages, description: plainText(p.description) }
  } catch (e) {
    logClientError(bill?.toolId || '-', 'detail', 'vision', `Анализ не удался: ${(e as Error)?.message || 'ошибка'}`, content.slice(0, 200))
    throw e
  }
}

/* ── Полная карточка (tool-2), этап 1: верификация набора фото ──
   ОДИН vision-вызов: (1) определяет категорию/тип товара по фото «спереди»;
   (2) проверяет, один ли это товар на всех фото; (3) сверяет видимый ракурс
   каждого фото с заявленным пользователем. Снисходительность к погрешности
   нейросети заложена прямо в промпт — спорные случаи трактуются как корректные. */
export interface CardAngleCheck { index: number; stated: string; ok: boolean; note: string }
export interface CardAnalysis { category: string; type: string; sameProduct: boolean; sameProductNote: string; checks: CardAngleCheck[] }
export const SYSTEM_CARD =
  'Ты товаровед маркетплейсов (Wildberries, Ozon). Тебе дают несколько фото ОДНОГО товара с разных ракурсов; для каждого фото указан заявленный ПОЛЬЗОВАТЕЛЕМ ракурс (спереди, сзади, сбоку, деталь и т.п.). Сделай три вещи: ' +
  '1) определи категорию и точное название товара (ориентируйся на фото «спереди»); ' +
  '2) проверь, один и тот же ли это физический товар на ВСЕХ фото; ' +
  '3) для каждого фото оцени, соответствует ли видимый ракурс заявленному. ' +
  'ВАЖНО — учитывай погрешность съёмки и распознавания: помечай "разные товары" ТОЛЬКО если это ЯВНО разные предметы; помечай несоответствие ракурса ТОЛЬКО если оно ОЧЕВИДНО (например, заявлено «сзади», а на фото явный вид спереди). Любые спорные/пограничные случаи считай КОРРЕКТНЫМИ (ok=true). ' +
  'Верни СТРОГО JSON без markdown: { "category": "...", "type": "...", "sameProduct": true, "sameProductNote": "если товары разные — кратко что не так, иначе пусто", "checks": [ {"index":0,"stated":"спереди","ok":true,"note":"если ok=false — что видно на самом деле, иначе пусто"} ] }. Все значения строго НА РУССКОМ.'

export async function analyzeProductCard(photos: { url: string; angle: string }[], bill?: AIBill): Promise<CardAnalysis> {
  const list = photos.filter((p) => p.url).slice(0, 6)
  const fallback: CardAnalysis = { category: '', type: '', sameProduct: true, sameProductNote: '', checks: [] }
  if (!list.length) return fallback
  guardFree('card', bill)
  const listText = list.map((p, i) => `Фото ${i + 1} — заявленный ракурс: ${p.angle || 'не указан'}`).join('\n')
  let content = ''
  try {
    content = await chat(
      [
        { role: 'system', content: stagePrompt('card', SYSTEM_CARD) },
        { role: 'user', content: [{ type: 'text', text: `Проверь набор фото одного товара:\n${listText}\nОпредели товар, проверь единство товара и соответствие ракурсов.` }, ...list.map((p) => ({ type: 'image_url' as const, image_url: { url: p.url } }))] },
      ],
      { kind: 'vision', stageId: 'card', maxTokens: 1800, bill },
    )
    const p = extractJson(content) as { category?: unknown; type?: unknown; sameProduct?: unknown; sameProductNote?: unknown; checks?: unknown }
    const checks = Array.isArray(p.checks)
      ? (p.checks as Array<{ index?: unknown; stated?: unknown; ok?: unknown; note?: unknown }>).slice(0, 6).map((x, i) => ({
          index: typeof x.index === 'number' ? x.index : i,
          stated: String(x.stated ?? list[i]?.angle ?? ''),
          ok: x.ok !== false,
          note: String(x.note ?? '').trim(),
        }))
      : []
    return {
      category: String(p.category ?? ''),
      type: String(p.type ?? ''),
      sameProduct: p.sameProduct !== false,
      sameProductNote: String(p.sameProductNote ?? '').trim(),
      checks,
    }
  } catch (e) {
    logClientError(bill?.toolId || '-', 'card', 'vision', `Проверка карточки не удалась: ${(e as Error)?.message || 'ошибка'}`, content.slice(0, 200))
    throw e
  }
}

export const SYSTEM_INFO =
  'Ты копирайтер карточек маркетплейсов. Сгенерируй ровно 4 коротких продающих преимущества товара. Каждое с новой строки, начинается с символа ✦, до 6 слов. Только список, без вступления и markdown.'

export async function infographicIdea(category: string, type: string, bill?: AIBill, lang: Lang = 'ru'): Promise<string> {
  guardFree('idea', bill)
  const out = await generateText(stagePrompt('info', SYSTEM_INFO) + langClause(lang), `Товар: ${type || category || 'товар'} (категория: ${category}). Дай 4 преимущества.`, { maxTokens: 1200, temperature: 0.85, stageId: 'info', bill })
  return plainText(out) // в поле пользователя — только чистый текст, никогда JSON
}

/* ── SEO-пакет для полной карточки товара ── */
export interface SeoText { title: string; short: string; full: string }
export const SYSTEM_SEO =
  'Ты SEO-копирайтер маркетплейсов (Wildberries, Ozon, Яндекс Маркет). Проанализируй рынок и конкурентов в нише товара и подготовь продающий SEO-текст. Верни СТРОГО JSON без markdown: { "title": "SEO-название до 110 символов с ключевыми поисковыми запросами", "short": "короткое описание до 250 символов для верха карточки", "full": "полное продающее описание 600-1200 символов: вступление, затем 4-6 преимуществ (каждое с новой строки, начинается с символа ✦), особенности материалов и применения" }. ВСЕ значения строго НА РУССКОМ ЯЗЫКЕ. В поле full используй настоящие переносы строк.'

function specsStr(specs: ProductSpec[]): string {
  return specs.map((s) => `${s.label}: ${s.value}`).join(', ') || '—'
}

export async function generateSeo(category: string, type: string, specs: ProductSpec[], advantages: string[] = [], bill?: AIBill, lang: Lang = 'ru'): Promise<SeoText> {
  const content = await chat(
    [
      { role: 'system', content: stagePrompt('seo', SYSTEM_SEO) + langClause(lang) },
      { role: 'user', content: `Товар: ${type || category || 'товар'}. Категория: ${category || '—'}. Характеристики: ${specsStr(specs)}. Преимущества: ${advantages.join('; ') || '—'}. Сгенерируй SEO-пакет.` },
    ],
    { kind: 'text', stageId: 'seo', maxTokens: 1800, temperature: 0.7, bill },
  )
  const p = extractJson(content) as { title?: unknown; short?: unknown; full?: unknown }
  return { title: String(p.title ?? '').trim(), short: String(p.short ?? '').trim(), full: String(p.full ?? '').trim() }
}

export const SYSTEM_DESC =
  'Ты SEO-копирайтер маркетплейсов. Напиши АЛЬТЕРНАТИВНЫЙ вариант полного продающего описания товара (600-1000 символов): короткое вступление и 4-6 преимуществ, каждое с новой строки начинается с символа ✦. Строго НА РУССКОМ, без markdown и заголовков.'

export async function regenerateDescription(category: string, type: string, specs: ProductSpec[], bill?: AIBill, lang: Lang = 'ru'): Promise<string> {
  guardFree('idea', bill)
  return generateText(stagePrompt('idea', SYSTEM_DESC) + langClause(lang), `Товар: ${type || category || 'товар'} (${category}). Характеристики: ${specsStr(specs)}. Дай свежий вариант описания, отличный от стандартного.`, { maxTokens: 1500, temperature: 0.95, stageId: 'idea', bill })
}

/* ── ИИ-фотомодель (tool-3), этап 2: характеристики товара ──
   Возвращает ОБЫЧНЫЕ характеристики (текст) + характеристики С ВАРИАНТАМИ (раскрываются,
   у каждой набор опций + значение по умолчанию) — они влияют на примерку/генерацию. */
export interface VariantSpec { label: string; value: string; options: string[] }
export interface ModelAnalysis { specs: ProductSpec[]; variants: VariantSpec[] }
export const SYSTEM_MODEL_SPECS =
  'Ты товаровед одежды и аксессуаров маркетплейсов. По фото товара (Photo 1) определи характеристики. Верни СТРОГО JSON без markdown: { "specs": [{"label":"параметр","value":"значение"} — 5-7 обычных характеристик: материал, цвет, состав, сезон и т.п.], "variants": [{"label":"параметр","value":"наиболее вероятное значение","options":["вариант1","вариант2","вариант3","вариант4"]} — 3-5 характеристик С ВАРИАНТАМИ, влияющих на внешний вид при примерке: например «Тип рукавов» (Короткий/Длинный/3-4/Без рукавов), «Длина изделия», «Посадка», «Вырез». Только релевантные ИМЕННО этому товару] }. Все значения строго НА РУССКОМ.'

export async function analyzeModelSpecs(images: string[], ctx: { category: string; type: string }, bill?: AIBill, lang: Lang = 'ru'): Promise<ModelAnalysis> {
  guardFree('modelspecs', bill)
  const imgs = images.filter(Boolean).slice(0, 4)
  const userText = `Товар: ${ctx.type || ctx.category || 'товар'} (${ctx.category || '—'}). Определи обычные характеристики и характеристики с вариантами для примерки.`
  let content = ''
  try {
    content = await chat(
      [
        { role: 'system', content: stagePrompt('modelspecs', SYSTEM_MODEL_SPECS) + langClause(lang) },
        { role: 'user', content: [{ type: 'text', text: userText }, ...imgs.map((u) => ({ type: 'image_url' as const, image_url: { url: u } }))] },
      ],
      { kind: 'vision', stageId: 'modelspecs', maxTokens: 1600, bill },
    )
    const p = extractJson(content) as { specs?: unknown; variants?: unknown }
    const specs = Array.isArray(p.specs)
      ? (p.specs as Array<{ label?: unknown; value?: unknown }>).slice(0, 10).map((x) => ({ label: String(x.label ?? ''), value: String(x.value ?? '') })).filter((x) => x.label)
      : []
    const variants = Array.isArray(p.variants)
      ? (p.variants as Array<{ label?: unknown; value?: unknown; options?: unknown }>).slice(0, 8).map((x) => ({ label: String(x.label ?? ''), value: String(x.value ?? ''), options: (Array.isArray(x.options) ? x.options : []).slice(0, 8).map(String).filter(Boolean) })).filter((x) => x.label && x.options.length)
      : []
    return { specs, variants }
  } catch (e) {
    logClientError(bill?.toolId || '-', 'modelspecs', 'vision', `Анализ не удался: ${(e as Error)?.message || 'ошибка'}`, content.slice(0, 200))
    throw e
  }
}

/* Подбор вариантов значений для характеристики, добавленной пользователем вручную. */
export const SYSTEM_OPTIONS =
  'Ты товаровед одежды. Дай короткие варианты значений для указанной характеристики одежды/товара. Верни СТРОГО JSON-массив строк (4-6 штук) НА РУССКОМ, без markdown. Пример для «Тип рукавов»: ["Короткий","Длинный","3/4","Без рукавов"].'
export async function suggestVariantOptions(label: string, ctx: { type?: string }, bill?: AIBill): Promise<string[]> {
  guardFree('options', bill)
  const raw = await generateText(stagePrompt('options', SYSTEM_OPTIONS), `Характеристика: «${label}». Товар: ${ctx.type || 'одежда'}. Дай варианты значений.`, { maxTokens: 400, temperature: 0.5, stageId: 'options', bill })
  try { const arr = JSON.parse((raw.match(/\[[\s\S]*\]/) || ['[]'])[0]); return Array.isArray(arr) ? arr.slice(0, 8).map(String).filter(Boolean) : [] } catch { return [] }
}

/* ── «Свой вариант фона» (tool-9), этап 2: параметры размещения товара на фоне ──
   По фото товара (Photo 1) и фону (Photo 2) возвращает ОБЫЧНЫЕ характеристики товара (текст)
   + параметры С ВАРИАНТАМИ, влияющие на то, как товар встанет на фон (масштаб, ракурс, тени, свет). */
export const SYSTEM_BG_SPECS =
  'Ты фотограф предметной съёмки для маркетплейсов. Первое фото (Photo 1) — товар, второе (Photo 2) — фон/сцена, на которую его поместят. Определи параметры. Верни СТРОГО JSON без markdown: { "specs": [{"label":"параметр","value":"значение"} — 5-7 обычных характеристик ТОВАРА: тип, материал, цвет, форма, основной размер и т.п.], "variants": [{"label":"параметр","value":"наиболее подходящее под этот фон значение","options":["вариант1","вариант2","вариант3","вариант4"]} — 4-6 параметров С ВАРИАНТАМИ, влияющих на РАЗМЕЩЕНИЕ товара на фоне: например «Размер товара в кадре» (Мелкий/Средний/Крупный/Очень крупный), «Положение» (Слева/По центру/Справа), «Ракурс» (Фронтально/Сбоку/Сверху/Три четверти), «Тени» (Мягкие/Чёткие/Лёгкие/Без тени), «Свет под фон» (Тёплый/Нейтральный/Холодный), «Отражение» (Нет/Лёгкое/Зеркальное)] }. Все значения строго НА РУССКОМ.'
export async function analyzeBgSpecs(images: string[], ctx: { category: string; type: string }, bill?: AIBill, lang: Lang = 'ru'): Promise<ModelAnalysis> {
  guardFree('bgspecs', bill)
  const imgs = images.filter(Boolean).slice(0, 4)
  const userText = `Товар: ${ctx.type || ctx.category || 'товар'} (${ctx.category || '—'}). Определи характеристики товара и параметры его размещения на фоне.`
  let content = ''
  try {
    content = await chat(
      [
        { role: 'system', content: stagePrompt('bgspecs', SYSTEM_BG_SPECS) + langClause(lang) },
        { role: 'user', content: [{ type: 'text', text: userText }, ...imgs.map((u) => ({ type: 'image_url' as const, image_url: { url: u } }))] },
      ],
      { kind: 'vision', stageId: 'bgspecs', maxTokens: 1600, bill },
    )
    const p = extractJson(content) as { specs?: unknown; variants?: unknown }
    const specs = Array.isArray(p.specs)
      ? (p.specs as Array<{ label?: unknown; value?: unknown }>).slice(0, 10).map((x) => ({ label: String(x.label ?? ''), value: String(x.value ?? '') })).filter((x) => x.label)
      : []
    const variants = Array.isArray(p.variants)
      ? (p.variants as Array<{ label?: unknown; value?: unknown; options?: unknown }>).slice(0, 8).map((x) => ({ label: String(x.label ?? ''), value: String(x.value ?? ''), options: (Array.isArray(x.options) ? x.options : []).slice(0, 8).map(String).filter(Boolean) })).filter((x) => x.label && x.options.length)
      : []
    return { specs, variants }
  } catch (e) {
    logClientError(bill?.toolId || '-', 'bgspecs', 'vision', `Анализ не удался: ${(e as Error)?.message || 'ошибка'}`, content.slice(0, 200))
    throw e
  }
}
