/* Вход через VK ID (id.vk.com, OAuth 2.1 + PKCE). Включается автоматически,
   когда в .env заданы client_id/secret приложения.
   Поток: /start → редирект на провайдера → /callback → JWT → редирект на фронт с #token=
   (Вход через MAX реализован отдельно через бот-флоу — см. maxbot.js) */
import { createHash, randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { findUserByVk, findUserById, insertUser, touchLogin, fillPhone, fillEmail, publicUser } from './db.js'

const FRONTEND_URL = process.env.FRONTEND_URL || 'https://airoom-app.ru'
const API_PUBLIC_URL = process.env.API_PUBLIC_URL || '' // например https://airoom-app.ru

const VK_CLIENT_ID = process.env.VK_CLIENT_ID || ''
const VK_CLIENT_SECRET = process.env.VK_CLIENT_SECRET || ''

export const vkConfigured = () => !!(VK_CLIENT_ID && API_PUBLIC_URL)

/* state → { verifier, ts } (одно-процессный сервис — память достаточна) */
const pending = new Map()
const cleanPending = () => { const now = Date.now(); for (const [k, v] of pending) if (now - v.ts > 10 * 60 * 1000) pending.delete(k) }
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function issueAndRedirect(reply, user, jwtSecret) {
  const token = jwt.sign({ uid: user.id, vr: user.token_version }, jwtSecret, { expiresIn: '30d' })
  return reply.redirect(`${FRONTEND_URL}/#token=${encodeURIComponent(token)}`)
}
const fail = (reply, code) => reply.redirect(`${FRONTEND_URL}/#auth_error=${encodeURIComponent(code)}`)

/** Найти/создать пользователя по соц-идентичности. Согласие на обработку ПД
    пользователь даёт на экране провайдера при разрешении передачи данных. */
function upsertSocialUser({ field, extId, name, phone, email }) {
  let user = findUserByVk.get(String(extId))
  const now = Date.now()
  if (!user) {
    const info = insertUser.run({
      phone: phone || null, email: email || null,
      vk_id: field === 'vk_id' ? String(extId) : null,
      max_id: field === 'max_id' ? String(extId) : null,
      name: (name || '').slice(0, 60), password_hash: null,
      email_verified: email ? 1 : 0, // почта от провайдера уже подтверждена им
      consent_at: now, now,
    })
    user = findUserById.get(info.lastInsertRowid)
  } else {
    touchLogin.run(now, user.id)
    if (phone) fillPhone.run(phone, user.id)
    if (email) fillEmail.run(email, user.id)
  }
  return user
}

export function registerSocialRoutes(app, { jwtSecret }) {
  /* ── VK ID ── */
  app.get('/api/auth/vk/start', async (req, reply) => {
    if (!vkConfigured()) return reply.code(503).send({ error: 'NOT_CONFIGURED', message: 'Вход через VK ещё не подключён' })
    cleanPending()
    const state = b64url(randomBytes(24))
    const verifier = b64url(randomBytes(48))
    pending.set(state, { verifier, ts: Date.now() })
    const challenge = b64url(createHash('sha256').update(verifier).digest())
    const u = new URL('https://id.vk.com/authorize')
    u.searchParams.set('response_type', 'code')
    u.searchParams.set('client_id', VK_CLIENT_ID)
    u.searchParams.set('redirect_uri', `${API_PUBLIC_URL}/api/auth/vk/callback`)
    u.searchParams.set('state', state)
    u.searchParams.set('code_challenge', challenge)
    u.searchParams.set('code_challenge_method', 's256')
    u.searchParams.set('scope', 'phone email')
    return reply.redirect(u.toString())
  })

  app.get('/api/auth/vk/callback', async (req, reply) => {
    try {
      const { code, state, device_id: deviceId } = req.query || {}
      const rec = state ? pending.get(state) : null
      if (!code || !rec) return fail(reply, 'vk_state')
      pending.delete(state)

      const body = new URLSearchParams({
        grant_type: 'authorization_code', code,
        client_id: VK_CLIENT_ID, device_id: deviceId || '',
        redirect_uri: `${API_PUBLIC_URL}/api/auth/vk/callback`,
        code_verifier: rec.verifier, state,
      })
      if (VK_CLIENT_SECRET) body.set('client_secret', VK_CLIENT_SECRET)
      const tokenRes = await fetch('https://id.vk.com/oauth2/auth', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
      const tok = await tokenRes.json().catch(() => null)
      if (!tok?.access_token) { req.log.error({ tok }, 'vk token failed'); return fail(reply, 'vk_token') }

      const uiRes = await fetch('https://id.vk.com/oauth2/user_info', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: VK_CLIENT_ID, access_token: tok.access_token }),
      })
      const ui = await uiRes.json().catch(() => null)
      const vkUser = ui?.user
      if (!vkUser?.user_id) { req.log.error({ ui }, 'vk user_info failed'); return fail(reply, 'vk_user') }

      const phone = vkUser.phone ? String(vkUser.phone).replace(/\D/g, '') : null
      const user = upsertSocialUser({
        field: 'vk_id', extId: vkUser.user_id,
        name: [vkUser.first_name, vkUser.last_name].filter(Boolean).join(' '),
        phone: phone && /^79\d{9}$/.test(phone) ? phone : null,
        email: vkUser.email || null,
      })
      if (user.status !== 'active') return fail(reply, 'blocked')
      return issueAndRedirect(reply, user, jwtSecret)
    } catch (e) {
      req.log.error(e)
      return fail(reply, 'vk_error')
    }
  })

}
