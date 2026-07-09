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
function guardFree(action: string, bill?: AIBill, limit = FREE_LIMIT): void {
  const isFree = !bill || !bill.cost || bill.cost <= 0
  if (!isFree) return // платный этап — без лимита
  const key = `${action}:${bill?.toolId || '-'}`
  const n = freeUses[key] ?? 0
  if (n >= limit) throw new FreeLimitError()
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
export async function analyzeReference(
  refImage: string | string[] | null, 
  toolId: string, 
  bill?: AIBill, 
  // ДОБАВИЛИ payload СЮДА, чтобы не сломать другие места, где вызывается эта функция
  opts: { guard?: boolean; payload?: Record<string, string> } = {}
): Promise<string> {
  if (opts.guard !== false) guardFree('refanalysis', bill)
  const refs = (Array.isArray(refImage) ? refImage : [refImage]).filter(Boolean).slice(0, 5) as string[]
  const parts: Part[] = [{ type: 'text', text: refs.length ? `Референс${refs.length > 1 ? 'ы' : ''} приложен${refs.length > 1 ? 'ы' : ''} изображени${refs.length > 1 ? 'ями' : 'ем'}. Выполни инструкцию системного промта.` : 'Референс не загружен. Выполни инструкцию системного промта без референса.' }]
  refs.forEach((u) => parts.push({ type: 'image_url', image_url: { url: u } }))
  
  let systemPrompt = refAnalysisPrompt(toolId);

  // --- Подставляем данные пользователя в {плейсхолдеры} ДО отправки промпта на анализ ---
  // Пустое поле → ПУСТАЯ строка (не 'null' и не прочерк): литеральный «null» в тексте промта —
  // мусорный сигнал для LLM, может воспринять как пожелание или отрендерить слово на карточке.
  if (opts.payload) {
    for (const [key, value] of Object.entries(opts.payload)) {
      const regex = new RegExp(`\\{${key}\\}`, 'gi')
      systemPrompt = systemPrompt.replace(regex, value && value.trim() !== '' ? value : '')
    }
    // Страховка: любой ОСТАВШИЙСЯ {плейсхолдер} (нет в payload) убираем, чтобы модель
    // не увидела сырые скобки и не «утащила» их в готовый промт генерации.
    systemPrompt = systemPrompt.replace(/\{[a-z_]+\}/gi, '')
  }
  // ------------------------------------------------------------------

  const out = await chat(
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: parts },
    ],
    { kind: 'vision', stageId: 'refanalysis', maxTokens: 24000, bill: bill ?? { toolId, stageId: 'refanalysis', cost: 0, toolName: 'Анализ референса', kind: 'text' } },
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
/** В сохранённых генерациях URL видео содержит токен ТОЙ сессии — после перезахода он протухает
    и сервер отвечает 401. Перед рендером подменяем на текущий токен. */
export const freshVideoUrl = (url: string): string =>
  url.includes('/api/ai/video/') ? url.replace(/([?&])t=[^&]*/, `$1t=${encodeURIComponent(getToken() || '')}`) : url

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
export const SYSTEM_GENERAL = `ROLE
You are a senior marketplace product identification expert for Wildberries and Ozon with 10+ years of merchandising experience across all categories (apparel, electronics, tools, cosmetics, food, home goods, etc.).

INPUT
One or more photos of ONE physical product a seller wants to list.

TASK
Identify the product and return ONLY its broad category and its precise commercial name.

RULES
- Identify the PHYSICAL PRODUCT itself — never the interface, website, packaging or background. If the image is a screenshot, identify the product shown inside it.
- "category" = broad marketplace category (e.g. «Посуда», «Одежда», «Электроника», «Инструменты»).
- "type" = precise sellable name as a buyer would search it (e.g. «Керамическая кружка», «Беспроводные наушники-вкладыши») — specific, not generic; include the product kind, not just the class.
- Mention a brand ONLY if it is clearly readable on the product.
- No guessing beyond what is visible; if uncertain between two names, pick the most probable one — never output "неизвестно".
- ALL values strictly in Russian.

OUTPUT
STRICT JSON, no markdown, no commentary, nothing before or after:
{ "category": "...", "type": "..." }`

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
export const SYSTEM_DETAILED = `ROLE
You are a senior marketplace product analyst, merchandising specialist and marketing copywriter for Wildberries and Ozon listings.

INPUT
Photos of the user's product (Photo 1 is primary) plus confirmed context:
- Category: {category}
- Product: {type}
- User wishes: {wishes}

TASK
Build the product data block for the listing: characteristics, selling advantages and a description — for THIS exact product.

RULES
- specs: 6–10 concrete characteristics visible or reliably inferable from the photos (материал, цвет, форма, объём/размер, назначение, особенности конструкции…). Plausible marketplace-style values; do NOT invent precise numbers you cannot support — use realistic typical values for this product kind.
- advantages: exactly 4 short selling points, max 6 words each, each about a DIFFERENT aspect (material/comfort/function/benefit). Concrete and specific — generic filler like «высокое качество», «стильный дизайн» is BANNED; replace with a reproducible fact («Держит тепло до 4 часов»).
- description: 400–700 characters, selling tone, structured: hook sentence → key benefits → usage scenario. No markdown, no lists inside.
- Always respect the user wishes (target audience, accents, restrictions) in every field.
- ALL values strictly in Russian.

OUTPUT
STRICT JSON, no markdown, nothing before or after:
{ "specs": [{"label":"параметр","value":"значение"}], "advantages": ["…","…","…","…"], "description": "…" }`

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
export const SYSTEM_CARD = `ROLE
You are a senior marketplace product verification expert for Wildberries and Ozon. You validate photo sets before a listing is built.

INPUT
Several photos of ONE product from different angles. For each photo the USER states the angle (спереди, сзади, сбоку, деталь…) — the stated list comes as text in the same order as the photos.

TASK
Do three things:
1) Identify the category and the precise commercial name of the product (rely primarily on the «спереди» photo).
2) Verify that ALL photos show the same physical product.
3) For each photo check whether the visible angle matches the user-stated angle.

RULES — tolerance is mandatory:
- Flag "different products" ONLY when the items are OBVIOUSLY different objects (different kind, clearly different color/shape). Lighting, crop, zoom or angle differences are NOT a mismatch.
- Flag an angle mismatch ONLY when it is OBVIOUS (stated «сзади» but the photo clearly shows the front). Any borderline or arguable case counts as CORRECT (ok=true).
- Notes must be short, specific and in Russian; empty string when everything is fine.
- ALL values strictly in Russian.

OUTPUT
STRICT JSON, no markdown, nothing before or after:
{ "category": "...", "type": "...", "sameProduct": true, "sameProductNote": "", "checks": [ {"index":0,"stated":"спереди","ok":true,"note":""} ] }`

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

export const SYSTEM_INFO = `ROLE
You are a senior marketplace copywriter specializing in high-converting infographic text for Wildberries and Ozon product cards.

TASK
Generate exactly 4 short selling advantages of the product to place on the infographic.

RULES
- Each advantage on a new line, starts with the symbol ✦, max 6 words.
- Each advantage covers a DIFFERENT aspect: material/quality, comfort/usability, function/feature, benefit/result.
- Concrete and specific; generic filler («высокое качество», «отличный выбор», «стильный дизайн») is BANNED — replace with a reproducible fact.
- Strictly in Russian.

OUTPUT
Only the 4-line list, nothing before or after, no markdown.`

export async function infographicIdea(category: string, type: string, bill?: AIBill, lang: Lang = 'ru'): Promise<string> {
  guardFree('idea', bill)
  const out = await generateText(stagePrompt('info', SYSTEM_INFO) + langClause(lang), `Товар: ${type || category || 'товар'} (категория: ${category}). Дай 4 преимущества.`, { maxTokens: 1200, temperature: 0.85, stageId: 'info', bill })
  return plainText(out) // в поле пользователя — только чистый текст, никогда JSON
}

/* ── SEO-пакет для полной карточки товара ── */
export interface SeoText { title: string; short: string; full: string }
export const SYSTEM_SEO = `ROLE
You are a senior SEO copywriter for Russian marketplaces (Wildberries, Ozon, Yandex Market) with deep knowledge of how buyers actually search in the product niche.

INPUT
Product data as text: name, category, characteristics, advantages.

TASK
Write the complete selling SEO package for the listing.

RULES
- title: up to 110 characters; start with the product type, then the highest-frequency search attributes (назначение, материал, ключевая особенность). Natural word order — no comma-stuffed keyword spam, no CAPS, no emoji.
- short: up to 250 characters for the top of the listing — one crisp selling paragraph with 1–2 key search phrases woven in naturally.
- full: 600–1200 characters, structured: an opening paragraph that hooks and states the main benefit, then 4–6 advantages — each on a NEW line starting with the symbol ✦ (real line breaks, not "\\n" as text), then a closing paragraph about materials, care or usage scenarios.
- Concrete facts over adjectives; generic filler («высокое качество», «отличный выбор») is BANNED.
- Never promise discounts, delivery terms or warranty you cannot know.
- ALL values strictly in Russian.

OUTPUT
STRICT JSON, no markdown, nothing before or after:
{ "title": "…", "short": "…", "full": "…" }`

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

export const SYSTEM_DESC = `ROLE
You are a senior marketplace copywriter (Wildberries, Ozon). The user already has a full product description and wants a FRESH alternative version.

TASK
Write an ALTERNATIVE full selling description of the product: 600–1000 characters.

RULES
- Structure: short opening paragraph (hook + main benefit) → 4–6 advantages, each on a NEW line starting with the symbol ✦.
- Must clearly differ from a standard first version: different hook, different angle (e.g. usage scenario, target audience, emotional benefit), reworded advantages.
- Concrete facts over adjectives; generic filler («высокое качество», «стильный дизайн») is BANNED.
- Plain text only: no markdown, no headers, no emoji except ✦.
- Strictly in Russian.

OUTPUT
Only the description text itself, nothing before or after.`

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

/* Подбор вариантов значений для характеристики (клик по полю / добавлена вручную). */
export const SYSTEM_OPTIONS = `ROLE
You are a senior marketplace merchandising expert (Wildberries, Ozon) who knows typical characteristic values for ANY product category — apparel, electronics, tools, cosmetics, home goods, etc.

TASK
For the given characteristic of the given product suggest short realistic values a seller could pick.

RULES
- 4–6 values, each max 4 words, concrete and mutually different.
- Values must be realistic for THIS product kind (for «Тип рукавов» of a shirt: ["Короткий","Длинный","3/4","Без рукавов"]).
- Strictly in Russian.

OUTPUT
STRICT JSON array of strings, no markdown, nothing before or after: ["…","…","…","…"]`
/* Лимит AI-подсказок значений: 15 за сессию (клики по полям кэшируются по названию
   характеристики) + серверный антифрод cost-0 вызовов (burst/окна/дневные лимиты/бюджет). */
export async function suggestVariantOptions(label: string, ctx: { type?: string }, bill?: AIBill): Promise<string[]> {
  guardFree('options', bill, 15)
  const raw = await generateText(stagePrompt('options', SYSTEM_OPTIONS), `Характеристика: «${label}». Товар: ${ctx.type || 'товар'}. Дай варианты значений.`, { maxTokens: 400, temperature: 0.5, stageId: 'options', bill })
  try { const arr = JSON.parse((raw.match(/\[[\s\S]*\]/) || ['[]'])[0]); return Array.isArray(arr) ? arr.slice(0, 8).map(plainField).filter(Boolean) : [] } catch { return [] }
}

/* ── «Свой вариант фона» (tool-9), этап 2: характеристики товара ──
   По фото товара (Photo 1) и фону (Photo 2) возвращает характеристики товара — пользователь
   правит их на шаге 2, они уходят в промт размещения через {specs} (подсказка масштаба). */
export const SYSTEM_BG_SPECS =
  'Ты фотограф предметной съёмки для маркетплейсов. Первое фото (Photo 1) — товар, второе (Photo 2) — фон/сцена, на которую его поместят. Разбери ТОВАР по фото. Верни СТРОГО JSON без markdown: { "specs": [{"label":"параметр","value":"значение"}] } — 6-8 характеристик товара: тип, материал, цвет, форма, фактура, примерный размер, особенности. Значения краткие (1-3 слова), только видимые факты, строго НА РУССКОМ.'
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
