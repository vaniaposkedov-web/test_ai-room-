/* Вход через MAX (мессенджер): бот-флоу на Bot API (botapi.max.ru).
   Сайт выдаёт одноразовый код → пользователь отправляет его боту в MAX
   (или жмёт Start по диплинку) → бот подтверждает вход, сайт получает JWT. */
import jwt from 'jsonwebtoken'
import { findUserByMax, findUserById, insertUser, touchLogin, publicUser } from './db.js'

const TOKEN = process.env.MAX_BOT_TOKEN || ''
const API = process.env.MAX_BOT_API || 'https://botapi.max.ru'
const CODE_TTL_MS = 10 * 60 * 1000

export const maxConfigured = () => !!TOKEN

let botUsername = '' // подтягивается из /me при старте
let lastLoopTs = 0   // маячок живости long-poll цикла (для /api/health)
export const maxLoopAgeSec = () => (lastLoopTs ? Math.round((Date.now() - lastLoopTs) / 1000) : null)
const pending = new Map() // code -> { ts, status: 'pending'|'ok', token?, user? }

const cleanup = () => { const now = Date.now(); for (const [k, v] of pending) if (now - v.ts > CODE_TTL_MS) pending.delete(k) }

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { ...opts, headers: { Authorization: TOKEN, 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  return res.json().catch(() => null)
}
async function sendMessage(userId, text) {
  try { await api(`/messages?user_id=${userId}`, { method: 'POST', body: JSON.stringify({ text }) }) } catch { /* noop */ }
}

/** Создать одноразовый код входа. Диплинк несёт код в start-payload:
    если MAX передаст его в bot_started — вход подтвердится без ручного ввода. */
export function createMaxLogin() {
  cleanup()
  let code
  do { code = String(Math.floor(100000 + Math.random() * 900000)) } while (pending.has(code))
  pending.set(code, { ts: Date.now(), status: 'pending' })
  return { code, link: botUsername ? `https://max.ru/${botUsername}?start=${code}` : 'https://max.ru' }
}

/** Опрос статуса кода с фронта. */
export function pollMaxLogin(code) {
  cleanup()
  const rec = pending.get(String(code || ''))
  if (!rec) return { status: 'expired' }
  if (rec.status === 'ok') { pending.delete(String(code)) ; return { status: 'ok', token: rec.token, user: rec.user } }
  return { status: 'pending' }
}

/** Сопоставить код с пользователем MAX и выдать JWT. */
function authorize(code, maxUser, jwtSecret) {
  const rec = pending.get(code)
  if (!rec || rec.status !== 'pending' || !maxUser?.user_id) return false
  const now = Date.now()
  let user = findUserByMax.get(String(maxUser.user_id))
  if (!user) {
    const name = [maxUser.first_name ?? maxUser.name, maxUser.last_name].filter(Boolean).join(' ').slice(0, 60)
    const info = insertUser.run({ phone: null, email: null, vk_id: null, max_id: String(maxUser.user_id), name, password_hash: null, email_verified: 0, consent_at: now, now })
    user = findUserById.get(info.lastInsertRowid)
  } else {
    touchLogin.run(now, user.id)
  }
  if (user.status !== 'active') return false
  rec.status = 'ok'
  rec.token = jwt.sign({ uid: user.id, vr: user.token_version }, jwtSecret, { expiresIn: '30d' })
  rec.user = publicUser(user)
  return true
}

/** Фоновый long-polling обновлений бота. */
export function startMaxBot(jwtSecret, log) {
  if (!maxConfigured()) return
  ;(async () => {
    try {
      const me = await api('/me')
      botUsername = me?.username || ''
      log.info(`MAX bot connected: @${botUsername} (${me?.first_name ?? ''})`)
    } catch (e) { log.error(e, 'MAX /me failed') }

    let marker
    for (;;) {
      try {
        const q = marker != null ? `&marker=${marker}` : ''
        const res = await api(`/updates?timeout=45${q}`)
        lastLoopTs = Date.now()
        if (res?.marker != null) marker = res.marker
        for (const u of res?.updates ?? []) {
          log.info(`MAX update: ${u.update_type} from ${u.user?.user_id ?? u.message?.sender?.user_id ?? '?'} text="${String(u.message?.body?.text ?? u.payload ?? '').slice(0, 40)}"`)
          if (u.update_type === 'bot_started') {
            const from = u.user
            const payload = String(u.payload ?? u.start_payload ?? '').trim()
            const code = payload.match(/\d{6}/)?.[0]
            if (code && authorize(code, from, jwtSecret)) await sendMessage(from.user_id, 'Готово! Вы вошли на airoom-app.ru ✅ Вернитесь на сайт — вход подтверждён автоматически.')
            else if (from) await sendMessage(from.user_id, '👋 Здравствуйте! Это бот входа AIROOM.\n\nОтправьте сюда 6-значный код со страницы входа airoom-app.ru — и вы сразу войдёте в аккаунт.')
          } else if (u.update_type === 'message_created') {
            const m = u.message
            const from = m?.sender
            if (from?.is_bot) continue
            const code = String(m?.body?.text ?? '').match(/\b\d{6}\b/)?.[0]
            if (from && code && authorize(code, from, jwtSecret)) await sendMessage(from.user_id, 'Готово! Вы вошли на airoom-app.ru ✅ Вернитесь на сайт.')
            else if (from) await sendMessage(from.user_id, 'Код не найден или истёк. Получите новый код входа на airoom-app.ru и пришлите его сюда.')
          }
        }
      } catch (e) {
        log.error(e, 'MAX updates error')
        await new Promise((r) => setTimeout(r, 5000))
      }
    }
  })()
}
