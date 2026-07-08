/* ─────────────────────────────────
   Чат с выбором нейросети (инструмент «Чат с ИИ»).
   Сессии и история — в БД. Тарификация: ₽ по токенам (usage из ответа × тариф модели
   из каталога Zveno) → звёзды по курсу starRate с наценкой chatMarkup. Списание — только
   при успешном ответе. Модель выбирает пользователь, но строго из белого списка (chatModels).
───────────────────────────────── */
import {
  findUserById, getConfig,
  insertChat, listChats, getChat, renameChat, setChatModel, touchChat, deleteChat,
  insertChatMsg, listChatMsgs, deleteChatMsgs, countChats, insertOperation, insertAiCall, recordError,
  subLeft, chargeStarsCapped,
} from './db.js'
import { fetchModelPricing } from './aiproxy.js'

const ZVENO_BASE = process.env.ZVENO_BASE || 'https://api.zveno.ai/v1'
const ZVENO_KEY = process.env.ZVENO_KEY || ''

/* модели по умолчанию видимые пользователю (проверены на работоспособность). Весь каталог Zveno
   доступен админу; администратор включает/выключает видимость (aiconfig.chatVisible — массив id). */
export const DEFAULT_VISIBLE = [
  'google/gemini-2.5-flash-lite', 'google/gemini-3-flash-preview', 'openai/gpt-5-chat',
  'openai/gpt-4o-2024-08-06', 'anthropic/claude-sonnet-4.6', 'anthropic/claude-3-haiku',
  'deepseek/deepseek-chat-v3-0324', 'qwen/qwen3-235b-a22b-2507',
]
/* чат-текстовые модели каталога (исключаем image/audio/embed/video и т.п.) */
const NON_CHAT = /(image|audio|tts|whisper|embed|moderation|rerank|video|realtime)/i
export async function chatCatalog() {
  const list = await fetchModelPricing()
  return list.filter((m) => (m.type || 'chat') === 'chat' && !NON_CHAT.test(m.id))
}
const visibleIds = () => { const v = getConfig('aiconfig')?.chatVisible; return Array.isArray(v) && v.length ? v : DEFAULT_VISIBLE }
const defaultModel = () => visibleIds()[0] || 'google/gemini-2.5-flash-lite'
async function isAllowedModel(id) { if (!id) return false; const cat = await chatCatalog(); return cat.some((m) => m.id === id) }

const DEFAULT_SYSTEM = 'Ты — полезный ассистент сервиса AIROOM. Отвечай по-русски, ясно и по делу. Помогаешь с карточками товаров для маркетплейсов (Wildberries, Ozon), текстами, описаниями и идеями.'
const systemPrompt = () => { const s = getConfig('aiconfig')?.chatSystem; return (typeof s === 'string' && s.trim()) ? s.trim() : DEFAULT_SYSTEM }
/* лимит чатов на пользователя — настраивается в админке (aiconfig.chatMaxChats), дефолт 25 */
const maxChats = () => { const v = getConfig('aiconfig')?.chatMaxChats; return (typeof v === 'number' && v >= 1) ? Math.round(v) : 25 }
const HISTORY_LIMIT = 24   // сколько последних сообщений отправлять в контекст
/* Потолок длины ответа. Раньше 2000 — длинные ответы ОБРЕЗАЛИСЬ на полуслове.
   8000 токенов ≈ 20+ тыс. символов; тарификация и так по фактическим токенам
   (usage × тариф модели × наценка), поэтому длинный ответ сам списывает больше звёзд. */
const MAX_TOKENS = 16000

const genPid = () => 'PID' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
const parseImgs = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : [] } catch { return [] } }

/* тариф (₽ за 1k токенов) для модели — из каталога Zveno, иначе запасной */
async function priceFor(model) {
  try { const list = await fetchModelPricing(); const m = list.find((x) => x.id === model); if (m) return { in: m.in ?? 0.1, out: m.out ?? 0.3 } } catch { /* каталог недоступен — запасной тариф */ }
  return { in: 0.1, out: 0.3 }
}

/* проверка работоспособности модели (для админки: кнопка «Проверить») */
export async function testChatModel(model) {
  if (!ZVENO_KEY) return { ok: false, ms: 0, error: 'AI не настроен на сервере' }
  const t0 = Date.now()
  try {
    const res = await fetch(`${ZVENO_BASE}/chat/completions`, {
      method: 'POST', headers: { Authorization: `Bearer ${ZVENO_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Ответь одним словом: привет' }], max_tokens: 40 }),
      signal: AbortSignal.timeout(40000),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return { ok: false, ms: Date.now() - t0, error: String(j?.error?.message || `HTTP ${res.status}`).slice(0, 160) }
    return { ok: true, ms: Date.now() - t0, reply: String(j?.choices?.[0]?.message?.content || '').replace(/\n/g, ' ').slice(0, 80) }
  } catch (e) { return { ok: false, ms: Date.now() - t0, error: String(e?.message || 'ошибка').slice(0, 160) } }
}

export function registerChatRoutes(app, { auth }) {
  const guard = (req, reply) => { const u = auth(req); if (!u) { reply.code(401).send({ error: 'UNAUTHORIZED' }); return null } return u }

  app.get('/api/chat/models', async (req, reply) => {
    if (!guard(req, reply)) return
    const cat = await chatCatalog(); const vis = visibleIds()
    const byId = new Map(cat.map((m) => [m.id, m]))
    // порядок как в списке видимости (первая = по умолчанию) — админ управляет очерёдностью
    let models = vis.map((id) => byId.get(id)).filter(Boolean).map((m) => ({ id: m.id, label: m.name || m.id }))
    if (!models.length) models = cat.slice(0, 6).map((m) => ({ id: m.id, label: m.name || m.id }))
    return { models, default: models[0]?.id || defaultModel() }
  })

  app.get('/api/chat/list', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    return { chats: listChats.all(user.id) }
  })

  app.post('/api/chat', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    const limit = maxChats()
    if (countChats.get(user.id).n >= limit)
      return reply.code(403).send({ error: 'CHAT_LIMIT', message: `Достигнут лимит чатов (${limit}) — удалите старые, чтобы создать новый` })
    let model = String(req.body?.model || '')
    if (!(await isAllowedModel(model))) model = defaultModel()
    const now = Date.now()
    const info = insertChat.run(user.id, model, 'Новый чат', '{}', now, now)
    return { chat: getChat.get(Number(info.lastInsertRowid), user.id) }
  })

  app.get('/api/chat/:id', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    const chat = getChat.get(Number(req.params.id), user.id)
    if (!chat) return reply.code(404).send({ error: 'NOT_FOUND' })
    return { chat: { id: chat.id, model: chat.model, title: chat.title }, messages: listChatMsgs.all(chat.id) }
  })

  app.patch('/api/chat/:id', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    const chat = getChat.get(Number(req.params.id), user.id)
    if (!chat) return reply.code(404).send({ error: 'NOT_FOUND' })
    const now = Date.now()
    if (typeof req.body?.title === 'string') renameChat.run(req.body.title.slice(0, 120).trim() || 'Чат', now, chat.id, user.id)
    if (typeof req.body?.model === 'string' && (await isAllowedModel(req.body.model))) setChatModel.run(req.body.model, now, chat.id, user.id)
    return { chat: getChat.get(chat.id, user.id) }
  })

  app.delete('/api/chat/:id', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    const chat = getChat.get(Number(req.params.id), user.id)
    if (!chat) return reply.code(404).send({ error: 'NOT_FOUND' })
    deleteChatMsgs.run(chat.id); deleteChat.run(chat.id, user.id)
    return { ok: true }
  })

  app.post('/api/chat/:id/message', async (req, reply) => {
    const user = guard(req, reply); if (!user) return
    if (!ZVENO_KEY) return reply.code(503).send({ error: 'AI_DISABLED', message: 'Чат временно недоступен' })
    const chat = getChat.get(Number(req.params.id), user.id)
    if (!chat) return reply.code(404).send({ error: 'NOT_FOUND' })

    const content = String(req.body?.content || '').slice(0, 8000)
    const images = (Array.isArray(req.body?.images) ? req.body.images : []).filter((x) => typeof x === 'string' && x.length < 7_000_000).slice(0, 4)
    if (!content && !images.length) return reply.code(400).send({ error: 'EMPTY', message: 'Пустое сообщение' })

    // пре-валидация средств: баланс ИЛИ лимит подписки (точная стоимость известна после ответа)
    if (user.balance < 1 && subLeft(user.id) < 1) return reply.code(402).send({ error: 'INSUFFICIENT', message: 'Недостаточно звёзд — пополните баланс', balance: user.balance })

    let model = String(req.body?.model || chat.model)
    if (!(await isAllowedModel(model))) model = chat.model
    if (model !== chat.model) setChatModel.run(model, Date.now(), chat.id, user.id)

    const tUser = Date.now()
    insertChatMsg.run({ chat_id: chat.id, role: 'user', content, images: JSON.stringify(images), tokens: null, cost_stars: null, created_at: tUser })
    // автозаголовок по первому сообщению
    const all = listChatMsgs.all(chat.id)
    if (all.length <= 1 && content) renameChat.run(content.slice(0, 60), tUser, chat.id, user.id)

    // контекст для Zveno: system + последние сообщения
    const history = all.slice(-HISTORY_LIMIT)
    const msgs = [{ role: 'system', content: systemPrompt() }]
    for (const m of history) {
      const imgs = parseImgs(m.images)
      if (m.role === 'user' && imgs.length) msgs.push({ role: 'user', content: [{ type: 'text', text: m.content || '' }, ...imgs.map((u) => ({ type: 'image_url', image_url: { url: u } }))] })
      else msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content || '' })
    }

    let json
    try {
      const res = await fetch(`${ZVENO_BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ZVENO_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: msgs, max_tokens: MAX_TOKENS }),
      })
      if (!res.ok) {
        const t = await res.text().catch(() => '')
        recordError('tool-11', 'chat', 'text', `Сбой чата (${res.status})`, t.slice(0, 300), user.id)
        return reply.code(502).send({ error: 'GENERATION_FAILED', message: 'Модель недоступна — выберите другую или повторите' })
      }
      json = await res.json()
    } catch (e) {
      recordError('tool-11', 'chat', 'text', `Сбой чата: ${e?.message || 'ошибка'}`, null, user.id)
      return reply.code(502).send({ error: 'GENERATION_FAILED', message: 'Не удалось получить ответ, повторите' })
    }

    const replyText = String(json?.choices?.[0]?.message?.content || '').trim() || '…'
    const usage = json?.usage || {}
    const ptok = Number(usage.prompt_tokens) || 0
    const ctok = Number(usage.completion_tokens) || 0

    // стоимость: ₽ по токенам → звёзды (курс starRate, наценка chatMarkup)
    const cfg = getConfig('aiconfig') || {}
    const price = await priceFor(model)
    const costRub = (ptok / 1000) * price.in + (ctok / 1000) * price.out
    const starRate = (typeof cfg.starRate === 'number' && cfg.starRate > 0) ? cfg.starRate : 1
    const markup = (typeof cfg.chatMarkup === 'number' && cfg.chatMarkup > 0) ? cfg.chatMarkup : 1.5
    const minStars = (typeof cfg.chatMinStars === 'number' && cfg.chatMinStars >= 1) ? Math.round(cfg.chatMinStars) : 1
    const costStars = Math.max(minStars, Math.ceil((costRub * markup) / starRate))
    // списание: сначала лимит подписки, затем баланс (суммарно не больше доступного)
    const deduct = chargeStarsCapped(user.id, costStars)
    const balance = findUserById.get(user.id).balance

    const tBot = Date.now()
    insertChatMsg.run({ chat_id: chat.id, role: 'assistant', content: replyText, images: null, tokens: ptok + ctok, cost_stars: deduct, created_at: tBot })
    touchChat.run(tBot, chat.id)
    // лог операции (для админки) + учёт себестоимости
    try {
      insertOperation.run({
        user_id: user.id, pid: genPid(), tool_id: 'tool-11', tool_name: 'Чат с ИИ', kind: 'text', cost: deduct, status: 'Успешно',
        prompt: content, params: JSON.stringify({ model, chatId: chat.id, prompt_tokens: ptok, completion_tokens: ctok, costRub: +costRub.toFixed(4) }),
        src_images: JSON.stringify(images), result_image: null, created_at: tBot,
      })
      insertAiCall.run(user.id, 'tool-11', 'chat', 'text', model, ptok, ctok, 0, tBot)
    } catch { /* лог не критичен */ }

    return { message: { role: 'assistant', content: replyText, tokens: ptok + ctok, cost_stars: deduct, created_at: tBot }, balance, cost: deduct }
  })
}
