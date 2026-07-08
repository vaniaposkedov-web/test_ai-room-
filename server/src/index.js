/* ─────────────────────────────────────────────────────────────
   AIROOM Auth API — регистрация: российская почта + телефон РФ + пароль
   (подтверждение почты кодом из письма), вход по паролю, сброс пароля,
   вход через VK ID и MAX. Данные — на сервере в РФ (152-ФЗ).
───────────────────────────────────────────────────────────── */
import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from 'jsonwebtoken'
import { createHash, randomInt, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import {
  db, findUserByPhone, findUserByEmail, findUserById, insertUser, touchLogin, updateName,
  updatePendingUser, setEmailVerified, setPassword, attachEmail, updatePhone,
  bumpTokenVersion, listUsers, countUsers, getOtp, upsertOtp, bumpOtpAttempts, deleteOtp,
  publicUser, getConfig, setConfig, insertLead, listLeads, setLeadStatus, insertSupport, respondLead, listSupportMine,
  listErrors, clearErrors, recordError,
  setUserStatus, listOperationsRich, countOpsNonChat, listUserOpsAdmin, getOperationMedia, loadMediaValue, makeDbSnapshot, dataDirPath, dbFileSize, listAllPayments, financeTotals, operationTotals,
  chatUsersSummary, listUserChatsAdmin, getChatAny, listChatMsgs,
  topFreeToday, listQuarantined, liftQuarantine, freeSpendToday, dayKey,
  financeByTool, financeByMethod, recentPaymentsRaw, recentOperationsRaw, opsSinceDetailed,
  addBalance, insertPayment, listPayments, listOperations, listPromptTrace,
} from './db.js'
import { sendMailCode, mailConfigured, isRussianEmail } from './mail.js'
import { registerSocialRoutes, vkConfigured } from './social.js'
import { createMaxLogin, pollMaxLogin, startMaxBot, maxConfigured, maxLoopAgeSec } from './maxbot.js'
import { registerBillingRoutes, ykConfigured, roboConfigured, liveBilling, roboPaymentUrl } from './billing.js'
// ОТКЛЮЧЕНО: подписки «Для организаций» (вернуть при включении фичи)
// import { registerSubscriptionRoutes } from './subscription.js'
import { registerAiRoutes, aiConfigured, aiCostSummary } from './aiproxy.js'
import { registerChatRoutes, chatCatalog, testChatModel, DEFAULT_VISIBLE } from './chat.js'

const PORT = Number(process.env.PORT || 8717)
const HOST = process.env.HOST || '127.0.0.1'
const JWT_SECRET = process.env.JWT_SECRET
const OTP_SECRET = process.env.OTP_SECRET || JWT_SECRET
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''
const ADMIN_PASS = process.env.ADMIN_PASS || '' // пароль входа в админку → сервер выдаёт ADMIN_TOKEN
const DEV_MODE = process.env.SMS_DEV_MODE === '1' // отдавать код в ответе, пока SMTP не настроен
const ORIGINS = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)

if (!JWT_SECRET) { console.error('JWT_SECRET is required'); process.exit(1) }

const OTP_TTL_MS = 10 * 60 * 1000     // код из письма живёт 10 минут
const RESEND_COOLDOWN_MS = 45 * 1000  // повторная отправка не чаще раза в 45 сек
const MAX_SENDS_PER_HOUR = 5          // максимум писем на адрес в час
const MAX_ATTEMPTS = 5                // максимум попыток ввода кода
const TOKEN_TTL = '30d'
const MIN_PASSWORD = 8

// bodyLimit 30 МБ: фото товара уходят в base64 (data URL), дефолтный 1 МБ их режет (413).
// Не ниже nginx client_max_body_size (25m). Клиент дополнительно ужимает фото перед отправкой.
const app = Fastify({ logger: true, trustProxy: true, bodyLimit: 30 * 1024 * 1024 })
// толерантный JSON-парсер: POST с Content-Type: application/json и пустым телом → {}
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  if (!body || !String(body).trim()) return done(null, {})
  try { done(null, JSON.parse(body)) } catch (e) { e.statusCode = 400; done(e) }
})
// form-urlencoded — нужен для POST-колбэка Robokassa (ResultURL), если в кабинете выбран метод POST
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
  try { done(null, Object.fromEntries(new URLSearchParams(String(body || '')))) } catch (e) { done(e) }
})
await app.register(cors, {
  origin: ORIGINS.length ? ORIGINS : true,
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Token'],
})

/* Единый обработчик ошибок: пользователь никогда не видит внутренние детали
   (SQL-ограничения, стеки и т.п.) — только понятное сообщение. */
function uniqueField(err) {
  const m = String(err?.message || '')
  if (/users\.phone/i.test(m)) return 'phone'
  if (/users\.email/i.test(m)) return 'email'
  return null
}
app.setErrorHandler((error, req, reply) => {
  const f = uniqueField(error)
  if (f === 'phone') return reply.code(409).send({ error: 'PHONE_TAKEN', message: 'Этот номер телефона уже привязан к другому аккаунту' })
  if (f === 'email') return reply.code(409).send({ error: 'EMAIL_TAKEN', message: 'Эта почта уже зарегистрирована — войдите по паролю' })
  if (error.validation) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Проверьте правильность заполнения полей' })
  const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500
  if (status >= 500) { req.log.error(error); return reply.code(500).send({ error: 'SERVER_ERROR', message: 'Что-то пошло не так. Попробуйте ещё раз позже.' }) }
  return reply.code(status).send({ error: error.code || 'ERROR', message: error.message })
})

/* ── helpers ── */
const hashCode = (dest, code) => createHash('sha256').update(`${dest}:${code}:${OTP_SECRET}`).digest('hex')

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return `s2:${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}
function verifyPassword(stored, password) {
  if (!stored || !stored.startsWith('s2:')) return false
  const [, salt, hex] = stored.split(':')
  const a = Buffer.from(hex, 'hex')
  const b = scryptSync(password, salt, 64)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Нормализация телефона РФ: принимает 8/+7/без кода, возвращает 79XXXXXXXXX или null. */
function normalizePhone(raw) {
  const d = String(raw || '').replace(/\D/g, '')
  let p = null
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) p = `7${d.slice(1)}`
  else if (d.length === 10 && d[0] === '9') p = `7${d}`
  return p && /^79\d{9}$/.test(p) ? p : null // только мобильные РФ
}

/* примитивный rate-limit по IP: max 30 auth-запросов за 10 минут */
const ipHits = new Map()
function ipLimited(ip) {
  const now = Date.now()
  const rec = ipHits.get(ip)
  if (!rec || now - rec.start > 10 * 60 * 1000) { ipHits.set(ip, { start: now, n: 1 }); return false }
  rec.n += 1
  return rec.n > 30
}

function auth(req) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) return null
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    const user = findUserById.get(payload.uid)
    if (!user || user.status !== 'active' || user.token_version !== payload.vr) return null
    return user
  } catch { return null }
}
const issueToken = (user) => jwt.sign({ uid: user.id, vr: user.token_version }, JWT_SECRET, { expiresIn: TOKEN_TTL })

/** Проверка админ-токена из заголовка (с обрезкой пробелов — устойчиво к копипасте/переносам). */
const adminTokenOk = (req) => !!ADMIN_TOKEN && String(req.headers['x-admin-token'] || '').trim() === ADMIN_TOKEN

/** Выдать и отправить код на почту с учётом кулдауна и часового лимита. */
async function issueEmailCode(email, purpose, reply, log) {
  const now = Date.now()
  const prev = getOtp.get(email)
  if (prev && now - prev.last_sent_at < RESEND_COOLDOWN_MS) {
    reply.code(429).send({ error: 'COOLDOWN', retryAfter: Math.ceil((RESEND_COOLDOWN_MS - (now - prev.last_sent_at)) / 1000), message: 'Код уже отправлен — подождите немного' })
    return null
  }
  let sendCount = 1, windowStart = now
  if (prev && now - prev.send_window_start < 60 * 60 * 1000) {
    if (prev.send_count >= MAX_SENDS_PER_HOUR) { reply.code(429).send({ error: 'HOURLY_LIMIT', message: 'Лимит отправок исчерпан, попробуйте через час' }); return null }
    sendCount = prev.send_count + 1
    windowStart = prev.send_window_start
  }
  const code = String(randomInt(0, 10000)).padStart(4, '0')
  upsertOtp.run({ dest: email, purpose, code_hash: hashCode(email, code), expires_at: now + OTP_TTL_MS, now, send_count: sendCount, send_window_start: windowStart })
  try { await sendMailCode(email, code) }
  catch (e) { log.error(e); reply.code(502).send({ error: 'SEND_FAILED', message: 'Не удалось отправить письмо, попробуйте позже' }); return null }
  return code
}

/** Проверить код; null = ошибка уже отправлена в reply. burn=true — удалить код после успеха. */
function checkEmailCode(email, purpose, code, reply, { burn = true } = {}) {
  const rec = getOtp.get(email)
  const now = Date.now()
  if (!rec || rec.purpose !== purpose || rec.expires_at < now) { reply.code(400).send({ error: 'CODE_EXPIRED', message: 'Код истёк — запросите новый' }); return null }
  if (rec.attempts >= MAX_ATTEMPTS) { deleteOtp.run(email); reply.code(429).send({ error: 'ATTEMPTS_EXCEEDED', message: 'Превышено число попыток — запросите новый код' }); return null }
  if (rec.code_hash !== hashCode(email, code)) {
    bumpOtpAttempts.run(email)
    reply.code(400).send({ error: 'WRONG_CODE', message: 'Неверный код', attemptsLeft: MAX_ATTEMPTS - rec.attempts - 1 })
    return null
  }
  if (burn) deleteOtp.run(email)
  return true
}

/* ── health / providers ── */
app.get('/api/health', async () => ({ ok: true, mail: mailConfigured() ? 'smtp' : 'dev', billing: roboConfigured() ? 'robokassa' : ykConfigured() ? 'yookassa' : 'test', maxLoopAgeSec: maxLoopAgeSec(), ts: Date.now() }))
app.get('/api/auth/providers', async () => ({ password: true, mailLive: mailConfigured(), vk: vkConfigured(), max: maxConfigured() }))

/* ── регистрация: почта + телефон + пароль → код на почту ── */
app.post('/api/auth/register', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов, попробуйте позже' })
  const email = isRussianEmail(req.body?.email)
  if (!email) return reply.code(400).send({ error: 'BAD_EMAIL', message: 'Допустима только российская почта: домены .ru, .su, .рф (mail.ru, yandex.ru, vk.com)' })
  const phone = normalizePhone(req.body?.phone)
  if (!phone) return reply.code(400).send({ error: 'BAD_PHONE', message: 'Укажите мобильный номер РФ (+7 9XX…)' })
  const password = String(req.body?.password || '')
  if (password.length < MIN_PASSWORD) return reply.code(400).send({ error: 'WEAK_PASSWORD', message: `Пароль не короче ${MIN_PASSWORD} символов` })
  if (!req.body?.consent) return reply.code(400).send({ error: 'CONSENT_REQUIRED', message: 'Необходимо согласие на обработку персональных данных' })
  const name = String(req.body?.name || '').trim().slice(0, 60)

  const byEmail = findUserByEmail.get(email)
  if (byEmail && byEmail.email_verified) return reply.code(409).send({ error: 'EMAIL_TAKEN', message: 'Эта почта уже зарегистрирована — войдите по паролю' })
  const byPhone = findUserByPhone.get(phone)
  // номер уникален: если он уже занят другим аккаунтом (в т.ч. не подтверждённым) — сообщаем по-человечески
  if (byPhone && byPhone.id !== byEmail?.id) return reply.code(409).send({ error: 'PHONE_TAKEN', message: 'Этот номер телефона уже привязан к другому аккаунту' })

  const now = Date.now()
  if (byEmail) {
    // незавершённая регистрация — обновляем данные и шлём код заново
    updatePendingUser.run(name, phone, hashPassword(password), byEmail.id)
  } else {
    insertUser.run({ phone, email, vk_id: null, max_id: null, name, password_hash: hashPassword(password), email_verified: 0, consent_at: now, now })
  }
  const code = await issueEmailCode(email, 'reg', reply, req.log)
  if (code === null) return
  return { ok: true, retryAfter: RESEND_COOLDOWN_MS / 1000, ...(DEV_MODE && !mailConfigured() ? { devCode: code } : {}) }
})

/* ── подтверждение почты кодом → активация + токен ── */
app.post('/api/auth/confirm-email', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const email = isRussianEmail(req.body?.email)
  const code = String(req.body?.code || '').replace(/\D/g, '')
  if (!email || code.length !== 4) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Проверьте почту и код' })
  const user = findUserByEmail.get(email)
  if (!user) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Регистрация не найдена — начните заново' })
  if (!checkEmailCode(email, 'reg', code, reply)) return
  setEmailVerified.run(user.id)
  touchLogin.run(Date.now(), user.id)
  const fresh = findUserById.get(user.id)
  return { token: issueToken(fresh), user: publicUser(fresh) }
})

/* ── повторная отправка кода подтверждения ── */
app.post('/api/auth/resend-code', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const email = isRussianEmail(req.body?.email)
  if (!email) return reply.code(400).send({ error: 'BAD_EMAIL', message: 'Укажите российскую почту' })
  const user = findUserByEmail.get(email)
  if (!user || user.email_verified) return reply.code(400).send({ error: 'BAD_STATE', message: 'Для этой почты не требуется подтверждение' })
  const code = await issueEmailCode(email, 'reg', reply, req.log)
  if (code === null) return
  return { ok: true, retryAfter: RESEND_COOLDOWN_MS / 1000, ...(DEV_MODE && !mailConfigured() ? { devCode: code } : {}) }
})

/* ── вход: почта или телефон + пароль ── */
app.post('/api/auth/login', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const idRaw = String(req.body?.identifier || '').trim()
  const password = String(req.body?.password || '')
  const email = isRussianEmail(idRaw)
  const phone = normalizePhone(idRaw)
  const user = email ? findUserByEmail.get(email) : phone ? findUserByPhone.get(phone) : null
  if (!user || !user.password_hash || !verifyPassword(user.password_hash, password))
    return reply.code(401).send({ error: 'BAD_CREDENTIALS', message: 'Неверная почта/телефон или пароль' })
  if (user.status !== 'active') return reply.code(403).send({ error: 'BLOCKED', message: 'Аккаунт заблокирован' })
  if (!user.email_verified) return reply.code(403).send({ error: 'EMAIL_NOT_VERIFIED', email: user.email, message: 'Почта не подтверждена — мы отправим код повторно' })
  touchLogin.run(Date.now(), user.id)
  return { token: issueToken(user), user: publicUser(user) }
})

/* ── сброс пароля: запрос кода ── */
app.post('/api/auth/forgot', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const email = isRussianEmail(req.body?.email)
  if (!email) return reply.code(400).send({ error: 'BAD_EMAIL', message: 'Укажите российскую почту' })
  const user = findUserByEmail.get(email)
  // не раскрываем существование аккаунта
  if (!user || !user.email_verified) return { ok: true, retryAfter: RESEND_COOLDOWN_MS / 1000 }
  const code = await issueEmailCode(email, 'rst', reply, req.log)
  if (code === null) return
  return { ok: true, retryAfter: RESEND_COOLDOWN_MS / 1000, ...(DEV_MODE && !mailConfigured() ? { devCode: code } : {}) }
})

/* ── сброс пароля: код + новый пароль ── */
app.post('/api/auth/reset', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const email = isRussianEmail(req.body?.email)
  const code = String(req.body?.code || '').replace(/\D/g, '')
  const password = String(req.body?.password || '')
  if (!email || code.length !== 4) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Проверьте почту и код' })
  if (password.length < MIN_PASSWORD) return reply.code(400).send({ error: 'WEAK_PASSWORD', message: `Пароль не короче ${MIN_PASSWORD} символов` })
  const user = findUserByEmail.get(email)
  if (!user) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Аккаунт не найден' })
  if (!checkEmailCode(email, 'rst', code, reply)) return
  setPassword.run(hashPassword(password), user.id)
  bumpTokenVersion.run(user.id) // выход на всех устройствах
  const fresh = findUserById.get(user.id)
  touchLogin.run(Date.now(), fresh.id)
  return { token: issueToken(fresh), user: publicUser(fresh) }
})

/* ── текущий пользователь ── */
app.get('/api/auth/me', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  return { user: publicUser(user) }
})

app.patch('/api/auth/profile', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  if (req.body?.name !== undefined) updateName.run(String(req.body.name || '').trim().slice(0, 60), user.id)
  if (req.body?.phone !== undefined && String(req.body.phone).trim() !== '') {
    const phone = normalizePhone(req.body.phone)
    if (!phone) return reply.code(400).send({ error: 'BAD_PHONE', message: 'Укажите мобильный номер РФ (+7 9XX…)' })
    const taken = findUserByPhone.get(phone)
    if (taken && taken.id !== user.id) return reply.code(409).send({ error: 'PHONE_TAKEN', message: 'Этот номер уже привязан к другому аккаунту' })
    updatePhone.run(phone, user.id)
  }
  return { user: publicUser(findUserById.get(user.id)) }
})

/* ── смена пароля (или установка, если входили через MAX/VK и пароля ещё нет) ── */
app.post('/api/auth/change-password', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  const newPassword = String(req.body?.newPassword || '')
  if (newPassword.length < MIN_PASSWORD) return reply.code(400).send({ error: 'WEAK_PASSWORD', message: `Пароль не короче ${MIN_PASSWORD} символов` })
  if (user.password_hash) {
    // пароль уже есть — требуем текущий
    if (!verifyPassword(user.password_hash, String(req.body?.oldPassword || '')))
      return reply.code(400).send({ error: 'WRONG_PASSWORD', message: 'Текущий пароль неверный' })
  }
  setPassword.run(hashPassword(newPassword), user.id)
  bumpTokenVersion.run(user.id) // выход на остальных устройствах
  const fresh = findUserById.get(user.id)
  return { token: issueToken(fresh), user: publicUser(fresh) }
})

/* ── привязка почты к аккаунту (MAX/VK-пользователи): код на почту ── */
app.post('/api/auth/attach-email', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  const email = isRussianEmail(req.body?.email)
  if (!email) return reply.code(400).send({ error: 'BAD_EMAIL', message: 'Допустима только российская почта: домены .ru, .su, .рф' })
  const taken = findUserByEmail.get(email)
  if (taken && taken.id !== user.id) return reply.code(409).send({ error: 'EMAIL_TAKEN', message: 'Эта почта уже привязана к другому аккаунту' })
  const code = await issueEmailCode(email, 'att', reply, req.log)
  if (code === null) return
  return { ok: true, retryAfter: RESEND_COOLDOWN_MS / 1000, ...(DEV_MODE && !mailConfigured() ? { devCode: code } : {}) }
})
app.post('/api/auth/confirm-attach', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  const email = isRussianEmail(req.body?.email)
  const code = String(req.body?.code || '').replace(/\D/g, '')
  if (!email || code.length !== 4) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Проверьте почту и код' })
  if (!checkEmailCode(email, 'att', code, reply)) return
  attachEmail.run(email, user.id)
  return { user: publicUser(findUserById.get(user.id)) }
})

/* ── выход на всех устройствах ── */
app.post('/api/auth/logout-all', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  bumpTokenVersion.run(user.id)
  return { ok: true }
})

/* ── заявки с лендинга (форма «Начать проект» / контакты) ── */
app.post('/api/leads', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const contact = String(req.body?.contact || '').trim().slice(0, 120)
  if (contact.length < 3) return reply.code(400).send({ error: 'BAD_CONTACT', message: 'Укажите телефон, e-mail или Telegram' })
  const name = String(req.body?.name || '').trim().slice(0, 80)
  const message = String(req.body?.message || '').trim().slice(0, 1000)
  const plan = req.body?.plan ? String(req.body.plan).slice(0, 60) : null
  insertLead.run(name, contact, message, plan, Date.now())
  return { ok: true }
})
app.get('/api/admin/leads', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  return { leads: listLeads.all() }
})
app.patch('/api/admin/leads/:id', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  const b = req.body || {}
  const status = ['new', 'done', 'answered', 'declined'].includes(b.status) ? b.status : 'done'
  // ответ/отказ: сохраняем текст ответа админа (виден пользователю в профиле)
  if (typeof b.response === 'string' || status === 'answered' || status === 'declined') {
    respondLead.run(status, typeof b.response === 'string' ? b.response.slice(0, 4000) : null, Date.now(), Number(req.params.id))
  } else {
    setLeadStatus.run(status, Number(req.params.id))
  }
  return { ok: true }
})

/* ── поддержка: пользователь оставляет заявку (привязана к аккаунту) ── */
app.post('/api/support', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  const contact = String(req.body?.contact || '').trim().slice(0, 120)
  if (contact.length < 3) return reply.code(400).send({ error: 'BAD_CONTACT', message: 'Укажите контакт для связи' })
  const name = (String(req.body?.name || '').trim() || user.name || 'Пользователь').slice(0, 80)
  const network = String(req.body?.network || '').trim().slice(0, 30)
  const message = String(req.body?.message || '').trim().slice(0, 2000)
  insertSupport.run(name, network ? `${network}: ${contact}` : contact, message, user.id, Date.now())
  return { ok: true }
})
/* ── мои обращения (для профиля) ── */
app.get('/api/support/mine', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  return { requests: listSupportMine.all(user.id) }
})

/* ── журнал ошибок: клиент сообщает о сбоях (анализ/генерация/парсинг), админ смотрит/чистит ── */
app.post('/api/errors', async (req, reply) => {
  const user = auth(req)
  if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
  const b = req.body || {}
  const message = String(b.message || '').slice(0, 300)
  if (!message) return reply.code(400).send({ error: 'BAD_INPUT' })
  recordError(String(b.scope || '-').slice(0, 60), String(b.stage || '-').slice(0, 40), String(b.kind || 'client').slice(0, 20), message, b.detail != null ? String(b.detail).slice(0, 1500) : null, user.id)
  return { ok: true }
})
app.get('/api/admin/errors', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  return { errors: listErrors.all() }
})
app.delete('/api/admin/errors', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  clearErrors.run()
  return { ok: true }
})
/* ход промтов: последние вызовы нейросети с полным текстом запроса/ответа (витрина в админке) */
app.get('/api/admin/prompt-trace', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  const tool = String(req.query?.tool || '').trim()
  const limit = Math.min(300, Math.max(1, Number(req.query?.limit) || 100))
  return { rows: listPromptTrace(tool || null, limit) }
})

/* ── общий конфиг генераций (промпты/модели/цены задаются в админке) ── */
app.get('/api/config/public', async () => ({ ...(getConfig('aiconfig') ?? {}), aiEnabled: aiConfigured() }))

app.get('/api/admin/config', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  return getConfig('aiconfig') ?? {}
})
app.put('/api/admin/config', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  const cfg = req.body && typeof req.body === 'object' ? req.body : {}
  setConfig('aiconfig', cfg)
  return { ok: true }
})

/* ── вход в админку по паролю → сервер выдаёт ADMIN_TOKEN (без ручного копирования токена) ── */
app.post('/api/admin/login', async (req, reply) => {
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много попыток, попробуйте позже' })
  const pass = String(req.body?.password || '')
  if (!ADMIN_PASS || !ADMIN_TOKEN || pass !== ADMIN_PASS) return reply.code(403).send({ error: 'BAD_PASSWORD', message: 'Неверный пароль администратора' })
  return { token: ADMIN_TOKEN }
})

/* ── админка: реальные данные (все роуты под X-Admin-Token) ── */
const adminGuard = (req, reply) => {
  if (!adminTokenOk(req)) { reply.code(403).send({ error: 'FORBIDDEN' }); return false }
  return true
}

app.get('/api/admin/users', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const limit = Math.min(Number(req.query?.limit ?? 200), 500)
  const offset = Math.max(Number(req.query?.offset ?? 0), 0)
  return { total: countUsers.get().n, users: listUsers.all(limit, offset) }
})

/* детали пользователя: профиль + платежи + операции (без чат-сообщений) + сводка по чатам */
app.get('/api/admin/users/:id', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const u = findUserById.get(Number(req.params.id))
  if (!u) return reply.code(404).send({ error: 'NOT_FOUND' })
  const chats = listUserChatsAdmin.all(u.id)
  const chatStats = { chats: chats.length, messages: chats.reduce((s, c) => s + c.messages, 0), stars: chats.reduce((s, c) => s + c.stars, 0) }
  return {
    user: { ...publicUser(u), email_verified: u.email_verified, vk_id: u.vk_id, max_id: u.max_id, last_login_at: u.last_login_at },
    payments: listPayments.all(u.id), operations: listUserOpsAdmin.all(u.id), chatStats,
  }
})

/* ручное начисление звёзд */
app.post('/api/admin/users/:id/topup', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const u = findUserById.get(Number(req.params.id))
  if (!u) return reply.code(404).send({ error: 'NOT_FOUND' })
  const stars = Math.round(Number(req.body?.stars))
  if (!Number.isFinite(stars) || stars === 0 || Math.abs(stars) > 100000) return reply.code(400).send({ error: 'BAD_AMOUNT' })
  addBalance.run(stars, u.id)
  insertPayment.run(u.id, stars, 0, 'Вручную (админ)', 'Успешно', null, Date.now())
  return { balance: findUserById.get(u.id).balance }
})

/* блокировка / разблокировка */
app.patch('/api/admin/users/:id', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const u = findUserById.get(Number(req.params.id))
  if (!u) return reply.code(404).send({ error: 'NOT_FOUND' })
  const status = req.body?.status === 'blocked' ? 'blocked' : 'active'
  setUserStatus.run(status, u.id)
  return { ok: true, status }
})

/* операции всех пользователей — расширенная история (PID, исходники/результат, промпт, параметры).
   Чат-сообщения (tool-11) исключены — для них отдельный просмотр переписок ниже. */
app.get('/api/admin/operations', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const limit = Math.min(Math.max(Number(req.query?.limit ?? 50), 1), 200)
  const offset = Math.max(Number(req.query?.offset ?? 0), 0)
  return { operations: listOperationsRich.all(limit, offset), total: countOpsNonChat.get().n }
})
/* ── Бекапы: скачать базу (или базу + фото) прямо из админки ──
   Снапшот делается VACUUM INTO (консистентно при живом WAL), затем стримится gzip/tar.gz. */
app.get('/api/admin/backup/info', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const { readdirSync, statSync } = await import('node:fs')
  const pathMod = await import('node:path')
  let mediaBytes = 0, mediaFiles = 0
  try { for (const f of readdirSync(pathMod.join(dataDirPath(), 'media'))) { mediaBytes += statSync(pathMod.join(dataDirPath(), 'media', f)).size; mediaFiles++ } } catch { /* папки может не быть */ }
  return { dbBytes: dbFileSize(), mediaBytes, mediaFiles }
})
app.get('/api/admin/backup/db', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const { createReadStream, unlink } = await import('node:fs')
  const { createGzip } = await import('node:zlib')
  const snap = makeDbSnapshot()
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  reply.header('Content-Type', 'application/gzip')
  reply.header('Content-Disposition', `attachment; filename="airoom-db-${stamp}.db.gz"`)
  const stream = createReadStream(snap).pipe(createGzip())
  stream.on('close', () => unlink(snap, () => {}))
  return reply.send(stream)
})
app.get('/api/admin/backup/full', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const { unlink } = await import('node:fs')
  const { spawn } = await import('node:child_process')
  const pathMod = await import('node:path')
  const snap = makeDbSnapshot()
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  reply.header('Content-Type', 'application/gzip')
  reply.header('Content-Disposition', `attachment; filename="airoom-full-${stamp}.tar.gz"`)
  // tar: снапшот БД (под именем airoom.db) + папка media
  const tar = spawn('tar', ['czf', '-', '-C', dataDirPath(), `--transform=s|${pathMod.basename(snap)}|airoom.db|`, pathMod.basename(snap), 'media'], { stdio: ['ignore', 'pipe', 'ignore'] })
  tar.on('close', () => unlink(snap, () => {}))
  return reply.send(tar.stdout)
})

/* фото операции (base64) — отдаются отдельно по клику, а не в общем списке */
app.get('/api/admin/operations/:id/media', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const row = getOperationMedia.get(Number(req.params.id))
  if (!row) return reply.code(404).send({ error: 'NOT_FOUND' })
  // маркеры file:<имя> раскрываются в data:-URL из data/media; legacy-base64 идёт как есть
  let src = []
  try { src = JSON.parse(row.src_images || '[]').map(loadMediaValue).filter(Boolean) } catch { /* битый JSON — пусто */ }
  return { id: row.id, src_images: JSON.stringify(src), result_image: loadMediaValue(row.result_image) }
})

/* ── админ-просмотр переписок «Чата с ИИ» ── */
app.get('/api/admin/chat-users', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  return { users: chatUsersSummary.all() }
})
app.get('/api/admin/chat-users/:id', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  return { chats: listUserChatsAdmin.all(Number(req.params.id)) }
})
app.get('/api/admin/chats/:id', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const c = getChatAny.get(Number(req.params.id))
  if (!c) return reply.code(404).send({ error: 'NOT_FOUND' })
  return { chat: { id: c.id, user_id: c.user_id, model: c.model, title: c.title, created_at: c.created_at }, messages: listChatMsgs.all(c.id) }
})

/* финансовая сводка: реальные платежи и списания */
app.get('/api/admin/finance', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const now = Date.now()
  const since = now - 30 * 86_400_000
  const day = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return +d }
  const days = []
  for (let i = 29; i >= 0; i--) {
    const ts = now - i * 86_400_000
    days.push({ day: day(ts), label: new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }), rub: 0, ops: 0, stars: 0 })
  }
  for (const p of recentPaymentsRaw.all(since)) { if (p.status !== 'Успешно') continue; const b = days.find((d) => d.day === day(p.created_at)); if (b) b.rub += p.rub }
  for (const o of recentOperationsRaw.all(since)) { const b = days.find((d) => d.day === day(o.created_at)); if (b) { b.ops += 1; b.stars += o.cost } }

  // ── помесячная аналитика (последние 6 месяцев) + текущий/прошлый месяц ──
  const MONTHS = 6
  const base = new Date(now); base.setDate(1); base.setHours(0, 0, 0, 0)            // начало текущего месяца
  const mkey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const monthKeys = []                                                              // от текущего к старым
  for (let i = 0; i < MONTHS; i++) monthKeys.push(mkey(+new Date(base.getFullYear(), base.getMonth() - i, 1)))
  const since6 = +new Date(base.getFullYear(), base.getMonth() - (MONTHS - 1), 1)
  const rev = Object.fromEntries(monthKeys.map((k) => [k, 0]))
  for (const p of recentPaymentsRaw.all(since6)) { if (p.status !== 'Успешно') continue; const k = mkey(p.created_at); if (k in rev) rev[k] += p.rub }
  const opm = Object.fromEntries(monthKeys.map((k) => [k, { ops: 0, stars: 0, q1k: 0, q2k: 0, q4k: 0, video: 0 }]))
  for (const o of opsSinceDetailed.all(since6)) {
    const m = opm[mkey(o.created_at)]; if (!m) continue
    m.ops += 1; m.stars += o.cost
    if (o.tool_id === 'tool-5') m.video += 1
    let q = null; try { q = JSON.parse(o.params || '{}').quality } catch { /* params может быть null/битый — пропускаем */ }
    if (q === '1k') m.q1k += 1; else if (q === '2k') m.q2k += 1; else if (q === '4k') m.q4k += 1
  }
  const curK = monthKeys[0], prevK = monthKeys[1]
  const monthly = {
    curMonth: curK, prevMonth: prevK,
    income: { cur: Math.round(rev[curK] || 0), prev: Math.round(rev[prevK] || 0) },
    spendStars: { cur: opm[curK].stars, prev: opm[prevK].stars },
    ops: { cur: opm[curK].ops, prev: opm[prevK].ops },
    quality: { '1k': opm[curK].q1k, '2k': opm[curK].q2k, '4k': opm[curK].q4k },
    video: opm[curK].video,
  }
  const byMonth = monthKeys.map((k) => ({ month: k, rub: Math.round(rev[k] || 0), ops: opm[k].ops, stars: opm[k].stars }))

  return {
    totals: { ...financeTotals.get(), ...operationTotals.get(), users: countUsers.get().n },
    byTool: financeByTool.all(),
    byMethod: financeByMethod.all(),
    daily: days,
    monthly,
    byMonth,
    payments: listAllPayments.all(),
  }
})

/* ── вход через VK ID ── */
registerSocialRoutes(app, { jwtSecret: JWT_SECRET })

/* ── биллинг: пакеты, пополнение, списание, история ── */
registerBillingRoutes(app, { auth })

/* ── AI-прокси: генерация на сервере (ключ/провайдер/модели скрыты) + биллинг по этапам ── */
registerAiRoutes(app, { auth })

/* ── чат с выбором нейросети: сессии, история, тарификация по токенам ── */
registerChatRoutes(app, { auth })

/* ── ОТКЛЮЧЕНО: подписка «Для организаций» (роуты не регистрируются; списания идут только с баланса,
      т.к. активных подписок нет — chargeStars в db.js прозрачно падает на баланс) ── */
// registerSubscriptionRoutes(app, { auth, adminTokenOk, liveBilling, roboPaymentUrl })

/* ── админка: антифрод бесплатных AI-вызовов — мониторинг и карантин ── */
app.get('/api/admin/antifraud', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const spend = freeSpendToday()
  return {
    today: { calls: spend.n, rub: +Number(spend.est).toFixed(2) },
    top: topFreeToday.all(dayKey()),
    quarantined: listQuarantined.all(Date.now()),
    settings: (getConfig('aiconfig') || {}).antifraud || null, // null = встроенные дефолты
  }
})
app.post('/api/admin/antifraud/unquarantine', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const userId = Number(req.body?.userId)
  if (!userId) return reply.code(400).send({ error: 'BAD_INPUT' })
  liftQuarantine.run(userId)
  return { ok: true }
})

/* ── админка: каталог чат-моделей Zveno (все + видимость + тарифы) ── */
app.get('/api/admin/chat-catalog', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const cfg = getConfig('aiconfig') || {}
  const vis = Array.isArray(cfg.chatVisible) && cfg.chatVisible.length ? cfg.chatVisible : DEFAULT_VISIBLE
  const cat = await chatCatalog()
  return {
    models: cat.map((m) => ({ id: m.id, name: m.name || m.id, vendor: m.vendor || '', ctx: m.ctx, in: m.in, out: m.out, visible: vis.includes(m.id) })),
    markup: typeof cfg.chatMarkup === 'number' ? cfg.chatMarkup : 1.5,
    minStars: typeof cfg.chatMinStars === 'number' ? cfg.chatMinStars : 1,
    starRate: typeof cfg.starRate === 'number' ? cfg.starRate : 1,
  }
})
/* проверка одной модели запросом в Zveno */
app.post('/api/admin/chat-test', async (req, reply) => {
  if (!adminGuard(req, reply)) return
  const model = String(req.body?.model || '')
  if (!model) return reply.code(400).send({ error: 'BAD_INPUT' })
  return testChatModel(model)
})

/* ── админка: себестоимость нейросети — живой баланс провайдера (₽) + реальная цена по инструментам ── */
app.get('/api/admin/zveno', async (req, reply) => {
  if (!adminTokenOk(req)) return reply.code(403).send({ error: 'FORBIDDEN' })
  return aiCostSummary()
})

/* ── вход через MAX (бот-флоу): код → бот → JWT ── */
app.post('/api/auth/max/init', async (req, reply) => {
  if (!maxConfigured()) return reply.code(503).send({ error: 'NOT_CONFIGURED', message: 'Вход через MAX ещё не подключён' })
  if (ipLimited(req.ip)) return reply.code(429).send({ error: 'TOO_MANY_REQUESTS', message: 'Слишком много запросов' })
  return createMaxLogin()
})
app.get('/api/auth/max/poll', async (req, reply) => {
  if (!maxConfigured()) return reply.code(503).send({ error: 'NOT_CONFIGURED' })
  return pollMaxLogin(req.query?.code)
})

/* чистка просроченных OTP раз в 10 минут */
setInterval(() => { try { db.prepare('DELETE FROM otp WHERE expires_at < ?').run(Date.now()) } catch { /* noop */ } }, 10 * 60 * 1000).unref()

app.listen({ port: PORT, host: HOST }).then(() => {
  console.log(`AIROOM auth API on http://${HOST}:${PORT} (mail: ${mailConfigured() ? 'smtp' : 'DEV'}, max: ${maxConfigured() ? 'bot' : 'off'})`)
  startMaxBot(JWT_SECRET, app.log) // long-polling обновлений MAX-бота
})
