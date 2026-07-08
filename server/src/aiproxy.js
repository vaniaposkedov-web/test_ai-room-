/* ─────────────────────────────────
   AI-прокси: единственная точка обращения к нейросети.
   Клиент НИКОГДА не видит провайдера, ключ и модели — всё на сервере.
   Биллинг по этапам: звёзды списываются ТОЛЬКО после успешной генерации этапа
   (за что выдали — за то и списали; ошибка этапа → списания нет).
───────────────────────────────── */
import { Readable } from 'node:stream'
import {
  findUserById, insertOperation, getConfig, insertAiCall, setAiCallCost,
  aiCostByTool, aiCostByModel, aiCostTotals, recordError, canSpend, chargeStars, chargeStarsCapped,
  getFreeUsage, bumpFreeUsage, getFreeStageUsage, bumpFreeStageUsage, addStrike, isQuarantined, freeSpendToday, insertPromptTrace, saveMediaFile,
  insertVideoJob, getVideoJob, updateVideoJob,
} from './db.js'

const ZVENO_BASE = process.env.ZVENO_BASE || 'https://api.zveno.ai/v1'
const ZVENO_KEY = process.env.ZVENO_KEY || ''
// дефолтные модели (можно переопределить в админке через aiconfig)
const DEFAULTS = {
  vision: 'google/gemini-2.5-flash-lite',
  text: 'mistralai/mistral-small-3.2-24b-instruct',
  image: 'google/gemini-3.1-flash-image-preview',
}
// лимит токенов ответа: админский лимит работает как ПОЛ (не даёт reasoning-моделям обрезать
// JSON), потолок — защита от абсурдных значений. Настраивается в админке (aiconfig.maxTokens).
const DEFAULT_MAX_TOKENS = 4000
const MAX_TOKENS_CEIL = 32000 // потолок ответа: длинные промты-ответы (10k+ символов) и reasoning-бюджет не должны резаться
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

/* ── Антифрод бесплатных (cost 0) обращений к нейросети («Начать анализ», «AI идея» и т.п.) ──
   Они стоят НАМ денег у провайдера. Многоуровневая защита (лимиты правятся в админке,
   aiconfig.antifraud; для обычных пользователей незаметна):
   1) карантин: злостные нарушители теряют бесплатные функции на N дней (платные работают);
   2) burst-кулдаун: не более 2 бесплатных вызовов за cooldownSec (цепочки «анализ→характеристики» проходят);
   3) окна 5 минут по пользователю и IP (память);
   4) дневной лимит пользователя — ПЕРСИСТЕНТНО в SQLite (рестарт не сбрасывает); новичкам (<newUserHours ч) — меньше;
   5) дневной лимит IP (память);
   6) глобальный стоп-кран: суммарная себестоимость бесплатных вызовов за день ≤ dayBudgetRub.
   Упор в дневной лимит = страйк (≤1/день); strikes страйков за strikeWindowDays → карантин. Всё в журнал «Ошибки». */
const AF_DEFAULTS = {
  user5m: 20, userDay: 80, newUserDay: 15, newUserHours: 24,
  ip5m: 40, ipDay: 200, cooldownSec: 3, burst: 2,
  dayBudgetRub: 300, strikes: 3, strikeWindowDays: 7, quarantineDays: 7,
  stageDay: { options: 20 }, // персистентные дневные лимиты по стадиям (0 = без лимита)
}
const afCfg = () => {
  const c = getConfig('aiconfig')?.antifraud || {}
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d)
  return {
    user5m: num(c.user5m, AF_DEFAULTS.user5m), userDay: num(c.userDay, AF_DEFAULTS.userDay),
    newUserDay: num(c.newUserDay, AF_DEFAULTS.newUserDay), newUserHours: num(c.newUserHours, AF_DEFAULTS.newUserHours),
    ip5m: num(c.ip5m, AF_DEFAULTS.ip5m), ipDay: num(c.ipDay, AF_DEFAULTS.ipDay),
    cooldownSec: num(c.cooldownSec, AF_DEFAULTS.cooldownSec), burst: Math.max(1, num(c.burst, AF_DEFAULTS.burst)),
    dayBudgetRub: num(c.dayBudgetRub, AF_DEFAULTS.dayBudgetRub),
    strikes: Math.max(1, num(c.strikes, AF_DEFAULTS.strikes)),
    strikeWindowDays: Math.max(1, num(c.strikeWindowDays, AF_DEFAULTS.strikeWindowDays)),
    quarantineDays: Math.max(1, num(c.quarantineDays, AF_DEFAULTS.quarantineDays)),
    stageDay: Object.fromEntries(Object.entries({ ...AF_DEFAULTS.stageDay, ...(c.stageDay && typeof c.stageDay === 'object' ? c.stageDay : {}) })
      .map(([k, v]) => [k, num(v, AF_DEFAULTS.stageDay[k] ?? 0)])),
  }
}
const WIN_5M = 5 * 60 * 1000
const WIN_DAY = 24 * 60 * 60 * 1000
const freeHits = new Map() // key -> [timestamps] (быстрые окна в памяти)
function hitsIn(key, windowMs) {
  const now = Date.now()
  const arr = (freeHits.get(key) || []).filter((t) => now - t < windowMs)
  freeHits.set(key, arr)
  return arr
}
const pushHit = (key) => { const arr = freeHits.get(key) || []; arr.push(Date.now()); freeHits.set(key, arr) }
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of freeHits) if (!v.some((t) => now - t < WIN_DAY)) freeHits.delete(k)
}, 30 * 60 * 1000).unref?.()
const abuseLogged = new Map() // дедуп журнала: key -> ts
function logAbuse(reason, userId, ip, detail) {
  const key = `${reason}:${userId}:${ip || '-'}`
  if (Date.now() - (abuseLogged.get(key) || 0) > 60 * 60 * 1000) {
    abuseLogged.set(key, Date.now())
    recordError('antifraud', reason, 'client', 'Антифрод: превышен лимит бесплатных AI-запросов', detail || `user ${userId}, ip ${ip || '-'}`, userId)
  }
}
/** Гейт бесплатного вызова. Возвращает null (пропустить) или текст отказа для пользователя. */
function freeGate(user, ip, stageId) {
  const cfg = afCfg()
  const soft = 'Слишком много запросов — попробуйте позже'
  // 1) карантин
  if (isQuarantined(user.id)) { logAbuse('quarantine-active', user.id, ip); return soft }
  // 1б) персистентный дневной лимит стадии (SQLite) — перезаход/новая сессия не сбрасывают
  const stageLimit = stageId ? cfg.stageDay[stageId] : 0
  if (stageLimit > 0 && getFreeStageUsage(user.id, stageId) >= stageLimit) {
    logAbuse('stage-day', user.id, ip, `user ${user.id}, ip ${ip || '-'}, стадия ${stageId}: лимит ${stageLimit}/сутки`)
    return 'Дневной лимит AI-подсказок исчерпан — попробуйте завтра'
  }
  // 2) burst-кулдаун: не более burst вызовов за cooldownSec (без журнала — это темп, не абуз)
  if (cfg.cooldownSec > 0 && hitsIn(`b:${user.id}`, cfg.cooldownSec * 1000).length >= cfg.burst)
    return 'Слишком часто — подождите пару секунд'
  // 3) окна 5 минут
  if (hitsIn(`u5:${user.id}`, WIN_5M).length >= cfg.user5m) { logAbuse('user-5min', user.id, ip); return soft }
  if (ip && hitsIn(`i5:${ip}`, WIN_5M).length >= cfg.ip5m) { logAbuse('ip-5min', user.id, ip); return soft }
  // 4) дневной лимит пользователя (SQLite): новичкам — урезанный
  const isNew = Date.now() - (user.created_at || 0) < cfg.newUserHours * 3_600_000
  const dayLimit = isNew ? cfg.newUserDay : cfg.userDay
  if (getFreeUsage(user.id).calls >= dayLimit) {
    const quarantined = addStrike(user.id, cfg.strikeWindowDays, cfg.strikes, cfg.quarantineDays)
    logAbuse(quarantined ? 'quarantine-on' : 'user-day', user.id, ip, `user ${user.id}, ip ${ip || '-'}, лимит ${dayLimit}/сутки${isNew ? ' (новый аккаунт)' : ''}${quarantined ? ' → КАРАНТИН' : ''}`)
    return soft
  }
  // 5) дневной лимит IP (память)
  if (ip && hitsIn(`id:${ip}`, WIN_DAY).length >= cfg.ipDay) { logAbuse('ip-day', user.id, ip); return soft }
  // 6) глобальный дневной бюджет себестоимости (0 = выключен); est учитывает ещё не оценённые вызовы
  if (cfg.dayBudgetRub > 0) {
    const spend = freeSpendToday()
    if (spend.est >= cfg.dayBudgetRub) { logAbuse('global-budget', user.id, ip, `бюджет ${cfg.dayBudgetRub}₽ исчерпан: ${spend.n} вызовов, ≈${spend.est.toFixed(2)}₽`); return 'AI-анализ временно недоступен — попробуйте позже' }
  }
  // пропуск: фиксируем во всех счётчиках
  pushHit(`b:${user.id}`); pushHit(`u5:${user.id}`); if (ip) { pushHit(`i5:${ip}`); pushHit(`id:${ip}`) }
  bumpFreeUsage(user.id)
  if (stageId && cfg.stageDay[stageId] > 0) bumpFreeStageUsage(user.id, stageId)
  return null
}

export const aiConfigured = () => !!ZVENO_KEY

/* публичный ID операции: PID + 8 цифр */
const genPid = () => 'PID' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
/* из messages вытаскиваем текст промпта (роли user) и исходные изображения (data-URL) */
function extractIO(messages) {
  let prompt = ''
  const imgs = []
  for (const m of messages || []) {
    const c = m?.content
    if (typeof c === 'string') { if (m.role !== 'system') prompt += (prompt ? '\n' : '') + c }
    else if (Array.isArray(c)) for (const p of c) {
      if (p?.type === 'text' && m.role !== 'system') prompt += (prompt ? '\n' : '') + (p.text || '')
      else if (p?.type === 'image_url' && p.image_url?.url) imgs.push(p.image_url.url)
    }
  }
  return { prompt: prompt.slice(0, 100000), imgs: imgs.slice(0, 4) } // журнал/трейс держат длинные промты целиком
}
/* не храним аномально большие картинки (защита от раздувания БД) */
const okMedia = (sIMG) => (typeof sIMG === 'string' && sIMG.length <= 7_000_000 ? sIMG : null)

/* модель выбирает СЕРВЕР (по этапу/инструменту/качеству/типу) — клиент модель не присылает и не знает.
   Для изображений в режиме 4K берём модель максимального качества (Nano Banana Pro),
   переопределяемо через aiconfig.models.image4k; обычные 1K/2K идут на штатную (flash). */
function resolveModel(kind, toolId, stageId, quality) {
  const cfg = getConfig('aiconfig') || {}
  // 1) явная модель этапа (detect/detail/seo/idea/info/generate) — высший приоритет
  if (stageId && cfg.stages?.[stageId]?.model) return cfg.stages[stageId].model
  // 2) 4K-изображение → модель максимального качества
  if (kind === 'image' && quality === '4k') return cfg.models?.image4k || 'google/gemini-3-pro-image-preview'
  // 3) модель инструмента (toolModels) — это модель ФИНАЛЬНОЙ генерации, НЕ подготовительных этапов.
  //    Иначе анализ фото (vision/text) уходил бы на image-модель инструмента и не давал нормальный JSON.
  const isPrep = stageId && stageId !== 'generate'
  if (!isPrep && toolId && cfg.toolModels?.[toolId]) return cfg.toolModels[toolId]
  // 4) глобальный дефолт по типу запроса
  return cfg.models?.[kind] || DEFAULTS[kind] || DEFAULTS.text
}

async function zvenoCall(body, log) {
  const res = await fetch(`${ZVENO_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ZVENO_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(240_000), // зависший upstream не держит соединение вечно (nginx ждёт 300 с)
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    // подробности — только в серверный лог, наружу никогда
    log?.warn?.({ status: res.status, detail: t.slice(0, 300) }, 'ai upstream error')
    const e = new Error('UPSTREAM')
    e.status = res.status
    e.detail = t.slice(0, 300)
    throw e
  }
  return res.json()
}

/* ── себестоимость: баланс провайдера (₽) через /credits; реальную ₽-стоимость каждого
   вызова считаем по приросту total_usage. Замеры сериализованы, чтобы параллельные
   генерации (карточка) не путали дельты; итоговая сумма всегда точная. ── */
async function fetchCredits() {
  if (!ZVENO_KEY) return null
  try {
    const res = await fetch(`${ZVENO_BASE}/credits`, { headers: { Authorization: `Bearer ${ZVENO_KEY}` }, signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const d = (await res.json())?.data || {}
    const num = (x) => { const n = parseFloat(x); return Number.isFinite(n) ? n : null }
    return { balance: num(d.balance), totalUsage: num(d.total_usage), totalCredits: num(d.total_credits), currency: d.currency || 'RUB' }
  } catch { return null }
}

let lastUsage = null
let creditsChain = Promise.resolve()
/* Потолок ₽ на один chat-вызов: если дельта total_usage больше — в неё попали чужие списания
   (видео-задачи, ручные пробы к API, простой между вызовами). Без потолка один такой вызов
   «впитывает» их все и, будучи бесплатным, ложно исчерпывает дневной антифрод-бюджет. */
const COST_CAP_RUB = 60
function captureCost(callId) {
  creditsChain = creditsChain.then(async () => {
    const c = await fetchCredits()
    if (!c || c.totalUsage == null) return
    if (lastUsage != null) {
      let cost = Math.max(0, +(c.totalUsage - lastUsage).toFixed(4))
      if (cost > COST_CAP_RUB) {
        recordError('ai', 'cost', 'server', `Аномальная дельта себестоимости ${cost}₽ — записано ${COST_CAP_RUB}₽`, `ai_call ${callId}: в дельту попали внешние списания (видео/пробы к API)`, null)
        cost = COST_CAP_RUB
      }
      try { setAiCallCost.run(cost, callId) } catch { /* учёт не критичен */ }
    }
    lastUsage = c.totalUsage
  }).catch(() => {})
}
/* Точная себестоимость text/vision вызова: токены × прайс модели (₽/1k, кэш 10 мин).
   Это лечит корневую проблему дельта-механики: при параллельной работе (видео, второй
   админ, пробы к API) чужие траты размазывались по бесплатным вызовам и ложно
   исчерпывали дневной антифрод-бюджет — все анализы падали у ВСЕХ пользователей. */
async function tokenCost(model, ptok, ctok) {
  try {
    const list = await fetchModelPricing()
    const m = list.find((x) => x.id === model)
    if (!m || (m.in == null && m.out == null)) return null
    return +((((ptok || 0) / 1000) * (m.in ?? 0)) + (((ctok || 0) / 1000) * (m.out ?? 0))).toFixed(4)
  } catch { return null }
}
/* text/vision — считаем точно по токенам; image — по дельте (цена картинки не в токенах) */
function captureCostSmart(callId, kind, model, ptok, ctok) {
  if (kind !== 'image' && (ptok || ctok)) {
    tokenCost(model, ptok, ctok).then((rub) => {
      if (rub != null) { try { setAiCallCost.run(rub, callId) } catch { /* не критично */ } }
      else captureCost(callId) // прайса нет — старый путь по дельте
    }).catch(() => captureCost(callId))
  } else captureCost(callId)
}

/* Видео списывает total_usage мимо captureCost (своя цена в usage.cost) — после завершения
   задачи пересинхронизируем lastUsage, иначе стоимость клипа прилипнет к следующему chat-вызову. */
function resyncUsage() {
  creditsChain = creditsChain.then(async () => {
    const c = await fetchCredits()
    if (c && c.totalUsage != null) lastUsage = c.totalUsage
  }).catch(() => {})
}

/* прайс по моделям провайдера: ₽ за 1k токенов (вход/выход) + размер контекста.
   Кэш ~10 мин — каталог большой (200+ моделей) и меняется редко. */
let pricingCache = { ts: 0, list: [] }
export async function fetchModelPricing() {
  if (!ZVENO_KEY) return []
  if (Date.now() - pricingCache.ts < 10 * 60 * 1000 && pricingCache.list.length) return pricingCache.list
  try {
    const res = await fetch(`${ZVENO_BASE}/models`, { headers: { Authorization: `Bearer ${ZVENO_KEY}` }, signal: AbortSignal.timeout(10000) })
    if (!res.ok) return pricingCache.list
    const data = (await res.json())?.data || []
    const num = (x) => { const n = parseFloat(x); return Number.isFinite(n) ? n : null }
    const list = data.map((m) => ({ id: m.id, name: m.name || m.id, vendor: m.vendor || m.owned_by || '', type: m.model_type || 'chat', in: num(m.price_in_per_1k), out: num(m.price_out_per_1k), ctx: Number(m.context_length) || null })).filter((m) => m.id)
    pricingCache = { ts: Date.now(), list }
    return list
  } catch { return pricingCache.list }
}

/* сводка себестоимости для админки: живой баланс провайдера + реальный расход по инструментам
   и по моделям (вызовы, токены, ₽) + прайс провайдера по моделям (₽/1k, контекст) */
export async function aiCostSummary() {
  // параллельно и с таймаутами — внешние запросы к провайдеру не должны вешать эндпоинт (иначе 504)
  const [credits, pricing] = await Promise.all([fetchCredits(), fetchModelPricing()])
  return {
    credits,
    byTool: aiCostByTool.all(),
    byModel: aiCostByModel.all(),
    pricing,
    totals: aiCostTotals.get(),
  }
}

export function registerAiRoutes(app, { auth }) {
  app.post('/api/ai/run', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    if (!ZVENO_KEY) return reply.code(503).send({ error: 'AI_DISABLED', message: 'Генерация временно недоступна' })

    const b = req.body || {}
    const kind = b.kind === 'image' ? 'image' : b.kind === 'text' ? 'text' : 'vision'
    const toolId = String(b.toolId || '')
    const stageId = String(b.stageId || '')
    const toolName = String(b.toolName || '').slice(0, 80)
    const opKind = b.opKind === 'text' ? 'text' : 'image'
    const quality = ['1k', '2k', '4k'].includes(b.quality) ? b.quality : null
    const cost = Math.round(Number(b.cost))
    if (!Number.isFinite(cost) || cost < 0 || cost > 1000) return reply.code(400).send({ error: 'BAD_COST' })
    if (!Array.isArray(b.messages) || !b.messages.length) return reply.code(400).send({ error: 'BAD_INPUT' })

    // проверка средств ДО генерации (лимит подписки ИЛИ баланс), списываем строго ПОСЛЕ успеха этапа
    if (cost > 0 && !canSpend(user, cost))
      return reply.code(402).send({ error: 'INSUFFICIENT', message: 'Недостаточно звёзд — пополните баланс', balance: user.balance })

    // бесплатные обращения к нейросети — многоуровневый антифрод (карантин/кулдаун/окна/бюджет)
    if (cost === 0) {
      const denied = freeGate(user, req.ip, stageId)
      if (denied) return reply.code(429).send({ error: 'RATE_LIMITED', message: denied })
    }

    const cfg = getConfig('aiconfig') || {}
    const model = resolveModel(kind, toolId, stageId, quality)
    const body = { model, messages: b.messages }
    if (b.modalities) body.modalities = b.modalities
    // лимит токенов: для текста/vision — пол = админский лимит (любая модель отвечает целиком),
    // картинкам max_tokens не навязываем (вывод — изображение, не текст).
    if (kind !== 'image') {
      const cfgMax = Number.isFinite(cfg.maxTokens) && cfg.maxTokens > 0 ? Math.round(cfg.maxTokens) : DEFAULT_MAX_TOKENS
      const want = Math.max(Number(b.max_tokens) || 0, cfgMax)
      body.max_tokens = clamp(want, 256, MAX_TOKENS_CEIL)
    } else if (Number.isFinite(b.max_tokens)) {
      body.max_tokens = clamp(Math.round(b.max_tokens), 1, MAX_TOKENS_CEIL)
    }
    if (Number.isFinite(b.temperature)) body.temperature = Math.min(2, Math.max(0, b.temperature))

    const t0 = Date.now()
    let json
    try {
      json = await zvenoCall(body, req.log)
    } catch (e) {
      // провайдер не упоминается; за ошибку этапа ничего не списываем
      recordError(toolId || '-', stageId || opKind, kind, `Сбой генерации (провайдер ${e?.status ?? '?'})`, e?.detail, user.id)
      return reply.code(502).send({ error: 'GENERATION_FAILED', message: 'Не удалось выполнить генерацию, попробуйте ещё раз' })
    }

    // результат генерации (текст и/или картинка); сырой ответ провайдера наружу не отдаём
    const msg = json?.choices?.[0]?.message || {}
    const img = msg.images?.[0]
    const image = img?.url ?? img?.image_url?.url ?? null

    // успех → списываем именно за этот этап (сначала лимит подписки, затем баланс) и фиксируем операцию
    let balance = user.balance
    if (cost > 0) {
      const r = chargeStars(user.id, cost)
      if (!r.ok) return reply.code(402).send({ error: 'INSUFFICIENT', message: 'Недостаточно звёзд', balance: user.balance })
      try {
        const io = extractIO(b.messages)
        insertOperation.run({
          user_id: user.id, pid: genPid(), tool_id: toolId, tool_name: toolName, kind: opKind, cost, status: 'Успешно',
          prompt: io.prompt, params: JSON.stringify({ quality, kind, model, cost }),
          src_images: JSON.stringify(io.imgs.map(okMedia).filter(Boolean).map(saveMediaFile).filter(Boolean)), // файлы на диске, в БД — маркеры
          result_image: saveMediaFile(okMedia(image)), created_at: Date.now(),
        })
      } catch { /* журнал операции не критичен для ответа пользователю */ }
      balance = findUserById.get(user.id).balance
    }

    // учёт себестоимости: фиксируем вызов + асинхронно снимаем реальную ₽-стоимость у провайдера
    try {
      const u = json?.usage || {}
      const callId = Number(insertAiCall.run(user.id, toolId, stageId, kind, model, u.prompt_tokens ?? null, u.completion_tokens ?? null, cost === 0 ? 1 : 0, Date.now()).lastInsertRowid)
      if (callId) captureCostSmart(callId, kind, model, u.prompt_tokens, u.completion_tokens)
    } catch { /* учёт не критичен для ответа пользователю */ }

    // ход промтов: полный текст запроса/ответа для админ-витрины (base64-картинки не пишем, только счёт)
    try {
      const io = extractIO(b.messages)
      const sysText = (b.messages || []).filter((m) => m?.role === 'system')
        .map((m) => typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'text').map((p) => p.text || '').join('\n') : '')
        .join('\n')
      const u = json?.usage || {}
      insertPromptTrace({
        user_id: user.id, tool_id: toolId || '-', stage_id: stageId || (kind === 'image' ? 'generate' : opKind), kind, model,
        req_system: sysText, req_user: io.prompt, req_images: io.imgs.length,
        resp_text: typeof msg.content === 'string' ? msg.content : '', resp_image: image ? 1 : 0,
        ptok: u.prompt_tokens ?? null, ctok: u.completion_tokens ?? null, ms: Date.now() - t0, created_at: Date.now(),
      })
    } catch { /* витрина не критична для ответа пользователю */ }

    // запрашивали картинку, а пришёл только текст — типичный признак «плохого» промта генерации
    if ((kind === 'image' || (Array.isArray(b.modalities) && b.modalities.includes('image'))) && !image)
      recordError(toolId || '-', stageId || 'generate', 'image', 'Модель вернула текст вместо изображения', (typeof msg.content === 'string' ? msg.content : '').slice(0, 200), user.id)
    return { content: typeof msg.content === 'string' ? msg.content : '', image, balance }
  })

  /* ── Видео-генерация (tool-5): асинхронный API Zveno /v1/videos ──
     Сабмит → задача в БД (цена фиксируется на сервере) → клиент опрашивает статус →
     при completed списываем ★ (идемпотентно) и отдаём видео через наш прокси (Zveno требует Bearer). */
  const VIDEO_DEFAULT = 'kwaivgi/kling-v3.0-std'
  const videoModel = () => {
    const cfg = getConfig('aiconfig') || {}
    return cfg.toolModels?.['tool-5'] || cfg.models?.video || VIDEO_DEFAULT
  }
  /* цена в ★: этап tool-5:generate из админки (дефолт 110 за клип до 5 с), 10 с — ×2 */
  const videoCost = (duration) => {
    const cfg = getConfig('aiconfig') || {}
    const base = (typeof cfg.stageCost?.['tool-5:generate'] === 'number' && cfg.stageCost['tool-5:generate'] >= 0) ? cfg.stageCost['tool-5:generate'] : 110
    return duration >= 10 ? base * 2 : base
  }
  const videoAuth = (req) => auth(req) || (req.query?.t ? auth({ headers: { authorization: `Bearer ${req.query.t}` } }) : null)

  app.post('/api/ai/video', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    if (!ZVENO_KEY) return reply.code(503).send({ error: 'AI_DISABLED', message: 'Генерация временно недоступна' })
    const b = req.body || {}
    const prompt = String(b.prompt || '').slice(0, 10000)
    if (!prompt) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Опишите движение' })
    const duration = clamp(Math.round(Number(b.duration) || 5), 3, 15)
    const aspect = ['16:9', '9:16', '1:1'].includes(b.aspect) ? b.aspect : '9:16'
    const image = typeof b.image === 'string' && b.image.startsWith('data:image') && b.image.length < 9_000_000 ? b.image : null
    const cost = videoCost(duration)
    if (cost > 0 && !canSpend(user, cost))
      return reply.code(402).send({ error: 'INSUFFICIENT', message: 'Недостаточно звёзд — пополните баланс', balance: user.balance })

    const model = videoModel()
    const body = {
      model, prompt, duration, aspect_ratio: aspect,
      // image-to-video: первый кадр (формат проверен пробами: frame_type + url/image_url{url})
      ...(image ? { frame_images: [{ frame_type: 'first_frame', url: image, image_url: { url: image } }] } : {}),
    }
    let job
    try {
      const res = await fetch(`${ZVENO_BASE}/videos`, { method: 'POST', headers: { Authorization: `Bearer ${ZVENO_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      job = await res.json().catch(() => null)
      if (!res.ok || !job?.id) {
        recordError('tool-5', 'video', 'video', `Сабмит видео не принят (${res.status})`, JSON.stringify(job).slice(0, 300), user.id)
        return reply.code(502).send({ error: 'GENERATION_FAILED', message: 'Не удалось запустить генерацию видео, попробуйте ещё раз' })
      }
    } catch (e) {
      recordError('tool-5', 'video', 'video', `Сабмит видео: ${e?.message || 'ошибка'}`, null, user.id)
      return reply.code(502).send({ error: 'GENERATION_FAILED', message: 'Не удалось запустить генерацию видео' })
    }
    insertVideoJob.run(job.id, user.id, 'tool-5', model, prompt, duration, aspect, cost, job.status || 'pending', Date.now())
    return { id: job.id, cost, model }
  })

  app.get('/api/ai/video/:id', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const jobRow = getVideoJob.get(String(req.params.id))
    if (!jobRow || jobRow.user_id !== user.id) return reply.code(404).send({ error: 'NOT_FOUND' })
    // финальные статусы уже зафиксированы в БД — не дёргаем Zveno повторно
    if (jobRow.status === 'completed') return { status: 'completed', url: `/api/ai/video/${jobRow.id}/content`, cost: jobRow.cost, costRub: jobRow.cost_rub }
    if (jobRow.status === 'failed') return { status: 'failed', message: 'Провайдер не справился — средства не списаны' }

    let st
    try { st = await (await fetch(`${ZVENO_BASE}/videos/${jobRow.id}`, { headers: { Authorization: `Bearer ${ZVENO_KEY}` } })).json() }
    catch { return { status: jobRow.status } }
    if (st?.status === 'completed') {
      const costRub = Number(st?.usage?.cost) || null
      if (!jobRow.charged) {
        const deduct = chargeStarsCapped(user.id, jobRow.cost) // лимит подписки → баланс
        try {
          insertOperation.run({
            user_id: user.id, pid: 'PID' + String(Math.floor(10_000_000 + Math.random() * 89_999_999)), tool_id: 'tool-5', tool_name: 'Видео-анимация', kind: 'image', cost: deduct, status: 'Успешно',
            prompt: jobRow.prompt, params: JSON.stringify({ model: jobRow.model, duration: jobRow.duration, aspect: jobRow.aspect, video: jobRow.id, costRub }),
            src_images: null, result_image: null, created_at: Date.now(),
          })
          const callId = Number(insertAiCall.run(user.id, 'tool-5', 'video', 'video', jobRow.model, null, null, 0, Date.now()).lastInsertRowid)
          if (callId && costRub != null) setAiCallCost.run(costRub, callId)
        } catch { /* журнал не критичен */ }
      }
      updateVideoJob.run('completed', costRub, 1, jobRow.id)
      resyncUsage()
      const balance = findUserById.get(user.id).balance
      return { status: 'completed', url: `/api/ai/video/${jobRow.id}/content`, cost: jobRow.cost, costRub, balance }
    }
    if (st?.status === 'failed') {
      updateVideoJob.run('failed', null, jobRow.charged, jobRow.id)
      recordError('tool-5', 'video', 'video', 'Видео-задача завершилась ошибкой у провайдера', JSON.stringify(st?.error || '').slice(0, 300), user.id)
      return { status: 'failed', message: 'Провайдер не справился — средства не списаны' }
    }
    updateVideoJob.run(st?.status || jobRow.status, null, jobRow.charged, jobRow.id)
    return { status: st?.status || jobRow.status }
  })

  /* прокси mp4: Zveno требует Bearer, а <video>-тег не умеет заголовки → токен допускаем в ?t= */
  app.get('/api/ai/video/:id/content', async (req, reply) => {
    const user = videoAuth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const jobRow = getVideoJob.get(String(req.params.id))
    if (!jobRow || jobRow.user_id !== user.id) return reply.code(404).send({ error: 'NOT_FOUND' })
    const headers = { Authorization: `Bearer ${ZVENO_KEY}` }
    if (req.headers.range) headers.Range = req.headers.range
    const res = await fetch(`${ZVENO_BASE}/videos/${jobRow.id}/content`, { headers })
    if (!res.ok || !res.body) return reply.code(502).send({ error: 'CONTENT_UNAVAILABLE' })
    reply.code(res.status)
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = res.headers.get(h)
      if (v) reply.header(h, v)
    }
    if (!res.headers.get('content-type')) reply.header('content-type', 'video/mp4')
    return reply.send(Readable.fromWeb(res.body))
  })
}
