/* Биллинг: пакеты звёзд, пополнение через ЮKassa (включается ключами в .env),
   списание за генерации, история. Пока ЮKassa не подключена — тестовый режим:
   звёзды зачисляются сразу с пометкой «Тест». Баланс — серверный (источник истины). */
import { randomUUID, createHash } from 'node:crypto'
import {
  addBalance, insertPayment, insertPaymentPurpose, updatePaymentStatus, findPaymentByYk, findPaymentById,
  listPayments, insertOperation, listOperations, countOperations, findUserById, getConfig,
  chargeStars, canSpend, getOrgPlan, activateSubscription,
  listUserOpsPage, countUserOpsNonChat, listUserPaymentsPage, countUserPayments,
} from './db.js'

const STAR_RATE = Number(process.env.STAR_RATE || 1) // ₽ за 1 ★ (фолбэк, если в админке курс не задан)

/* Курс и тарифные планы редактируются в админке и хранятся в aiconfig (источник истины).
   Если не заданы — используем env-курс и дефолтные PACKAGES. */
const cfgRate = () => { const r = Number(getConfig('aiconfig')?.starRate); return Number.isFinite(r) && r > 0 ? r : STAR_RATE }
const cfgPlans = () => {
  const p = getConfig('aiconfig')?.plans
  if (!Array.isArray(p) || !p.length) return null
  return p.filter((x) => x && x.id).map((x) => ({
    id: String(x.id),
    name: String(x.name || x.id),
    stars: Math.max(0, Math.round(Number(x.stars) || 0)),
    bonus: x.bonusOn === false ? 0 : Math.max(0, Math.round(Number(x.bonus) || 0)),
    rub: Math.max(0, Math.round(Number(x.rub) || 0)),
    popular: !!x.popular,
    hint: x.hint ? String(x.hint) : '',
  })).filter((x) => x.stars > 0)
}
const YK_SHOP_ID = process.env.YK_SHOP_ID || ''
const YK_SECRET = process.env.YK_SECRET || ''
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://airoom-app.ru'

export const ykConfigured = () => !!(YK_SHOP_ID && YK_SECRET)
const ykAuth = () => 'Basic ' + Buffer.from(`${YK_SHOP_ID}:${YK_SECRET}`).toString('base64')

/* Robokassa — агрегатор-агент: СБП, карты, кошельки; чеки 54-ФЗ выбивает сам Robokassa.
   Включается ключами ROBO_* из кабинета. Без них — прежний режим (ЮKassa или тест). */
const ROBO_LOGIN = process.env.ROBO_LOGIN || ''
const ROBO_PASS1 = process.env.ROBO_PASS1 || '' // пароль №1 — формирование платежа
const ROBO_PASS2 = process.env.ROBO_PASS2 || '' // пароль №2 — проверка ResultURL
const ROBO_TEST = process.env.ROBO_TEST === '1' || process.env.ROBO_TEST === 'true'
// фискализация (54-ФЗ): включить, если кабинет Robokassa требует чек в запросе
const ROBO_FISCAL = process.env.ROBO_FISCAL === '1' || process.env.ROBO_FISCAL === 'true'
const ROBO_SNO = process.env.ROBO_SNO || ''        // система налогообложения, напр. usn_income
const ROBO_VAT = process.env.ROBO_VAT || 'none'    // ставка НДС позиции чека
export const roboConfigured = () => !!(ROBO_LOGIN && ROBO_PASS1 && ROBO_PASS2)
const md5 = (s) => createHash('md5').update(String(s), 'utf8').digest('hex')

/* подключён любой провайдер → боевой режим (иначе тестовое зачисление) */
export const liveBilling = () => roboConfigured() || ykConfigured()

/* Универсальный платёж Robokassa: создаёт запись в payments (со stars и purpose) и возвращает URL оплаты.
   purpose: null — пополнение звёзд (зачисление stars), 'sub:<planId>' — активация подписки (robo-result). */
export function roboPaymentUrl(user, { rub, description, purpose = null, stars = 0 }) {
  if (!roboConfigured()) return null
  const info = insertPaymentPurpose.run(user.id, stars, rub, 'Robokassa', 'Ожидание', null, purpose, Date.now())
  const invId = Number(info.lastInsertRowid)
  const outSum = Number(rub).toFixed(2)
  const q = [`MerchantLogin=${encodeURIComponent(ROBO_LOGIN)}`, `OutSum=${outSum}`, `InvId=${invId}`]
  const sigParts = [ROBO_LOGIN, outSum, String(invId)]
  if (ROBO_FISCAL) {
    const receipt = { items: [{ name: description.slice(0, 120), quantity: 1, sum: Number(rub), payment_method: 'full_payment', payment_object: 'service', tax: ROBO_VAT }] }
    if (ROBO_SNO) receipt.sno = ROBO_SNO
    // ВАЖНО: в подписи Receipt участвует URL-кодированным ОДИН раз, а в ссылку кладётся
    // кодированным ДВАЖДЫ — сервер Robokassa декодирует query-параметр один раз и сверяет с подписью.
    const receiptEnc = encodeURIComponent(JSON.stringify(receipt))
    q.push(`Receipt=${encodeURIComponent(receiptEnc)}`)
    sigParts.push(receiptEnc)
  }
  sigParts.push(ROBO_PASS1)
  q.push(`Description=${encodeURIComponent(description)}`)
  q.push(`SignatureValue=${md5(sigParts.join(':'))}`, 'Culture=ru', 'Encoding=utf-8')
  if (user.email) q.push(`Email=${encodeURIComponent(user.email)}`)
  if (ROBO_TEST) q.push('IsTest=1')
  return `https://auth.robokassa.ru/Merchant/Index.aspx?${q.join('&')}`
}

/* Тарифные пакеты: bonus — бесплатные звёзды сверху */
export const PACKAGES = [
  { id: 'start', name: 'Старт', stars: 100, bonus: 0, hint: 'Попробовать все инструменты' },
  { id: 'studio', name: 'Студия', stars: 300, bonus: 30, hint: 'Для регулярных карточек', popular: true },
  { id: 'business', name: 'Бизнес', stars: 1000, bonus: 200, hint: 'Максимальная выгода для магазина' },
]
const MIN_CUSTOM = 300 // минимальная оплата пользователя, ₽ (курс 1★ = 1₽)
const MAX_CUSTOM = 100000

export function registerBillingRoutes(app, { auth }) {
  /* пакеты и курс (из админки → aiconfig, иначе дефолт) */
  app.get('/api/billing/packages', async () => {
    const rate = cfgRate()
    const list = cfgPlans() || PACKAGES
    return {
      rate,
      live: liveBilling(),
      packages: list.map((p) => ({
        id: p.id, name: p.name, stars: p.stars, bonus: p.bonus ?? 0,
        hint: p.hint ?? '', popular: !!p.popular,
        rub: p.rub && p.rub > 0 ? p.rub : Math.round(p.stars * rate),
      })),
      custom: { min: MIN_CUSTOM, max: MAX_CUSTOM },
    }
  })

  /* СБП напрямую (Robokassa.pay.startOp) — обход платёжной формы, которая отбивает СБП.
     Отдаёт клиенту параметры и подпись для startOp; Пароль #1 не покидает сервер.
     Подпись — от СЫРОЙ JSON-строки receipt: MD5(login:outSum:invId:receipt:пароль1)
     (проверено живым вызовом CreatePaymentView: error=null, инвойс создаётся). */
  app.post('/api/billing/topup-sbp', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    if (!roboConfigured()) return reply.code(503).send({ error: 'SBP_UNAVAILABLE', message: 'Оплата по СБП временно недоступна' })
    const rate = cfgRate()
    const list = cfgPlans() || PACKAGES
    const pkg = list.find((p) => p.id === req.body?.packageId)
    const stars = pkg ? pkg.stars : Math.round(Number(req.body?.stars))
    if (!Number.isFinite(stars) || stars < MIN_CUSTOM || stars > MAX_CUSTOM)
      return reply.code(400).send({ error: 'BAD_AMOUNT', message: `Количество звёзд: от ${MIN_CUSTOM} до ${MAX_CUSTOM}` })
    const bonus = pkg?.bonus ?? 0
    const credit = stars + bonus
    const rub = pkg && pkg.rub > 0 ? pkg.rub : Math.round(stars * rate)
    const description = `AIROOM: ${stars} звёзд${bonus ? ` + бонус ${bonus}` : ''}`
    const info = insertPaymentPurpose.run(user.id, credit, rub, 'Robokassa', 'Ожидание', null, null, Date.now())
    const invId = Number(info.lastInsertRowid)
    const outSum = Number(rub).toFixed(2)
    const receiptObj = { items: [{ name: description.slice(0, 120), quantity: 1, sum: Number(rub), payment_method: 'full_payment', payment_object: 'service', tax: ROBO_VAT }] }
    if (ROBO_SNO) receiptObj.sno = ROBO_SNO
    const receipt = JSON.stringify(receiptObj)
    const signature = md5([ROBO_LOGIN, outSum, String(invId), receipt, ROBO_PASS1].join(':'))
    return { merchantLogin: ROBO_LOGIN, outSum, invId, receipt, signature, email: user.email || '', stars: credit, rub }
  })

  /* пополнение: пакет по id или произвольное количество звёзд */
  app.post('/api/billing/topup', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const rate = cfgRate()
    const list = cfgPlans() || PACKAGES
    const pkg = list.find((p) => p.id === req.body?.packageId)
    const stars = pkg ? pkg.stars : Math.round(Number(req.body?.stars))
    if (!Number.isFinite(stars) || stars < MIN_CUSTOM || stars > MAX_CUSTOM)
      return reply.code(400).send({ error: 'BAD_AMOUNT', message: `Количество звёзд: от ${MIN_CUSTOM} до ${MAX_CUSTOM}` })
    const bonus = pkg?.bonus ?? 0
    const credit = stars + bonus
    const rub = pkg && pkg.rub > 0 ? pkg.rub : Math.round(stars * rate)

    if (!liveBilling()) {
      // тестовый режим до подключения провайдера оплаты
      addBalance.run(credit, user.id)
      insertPayment.run(user.id, credit, rub, 'Тест', 'Успешно', null, Date.now())
      const fresh = findUserById.get(user.id)
      return { dev: true, credited: credit, balance: fresh.balance }
    }

    // Robokassa (приоритетный провайдер): InvId = id записи платежа, зачисление — после ResultURL.
    if (roboConfigured()) {
      const url = roboPaymentUrl(user, { rub, stars: credit, description: `AIROOM: ${stars} звёзд${bonus ? ` + бонус ${bonus}` : ''}` })
      return { confirmationUrl: url }
    }

    // боевой режим: создаём платёж в ЮKassa, зачисление — после вебхука об оплате
    const body = {
      amount: { value: rub.toFixed(2), currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: `${FRONTEND_URL}/app/billing?status=return` },
      description: `AIROOM: ${stars} ★${bonus ? ` + бонус ${bonus} ★` : ''}`,
      metadata: { userId: String(user.id), credit: String(credit) },
      ...(user.email ? {
        receipt: {
          customer: { email: user.email },
          items: [{ description: `Пакет звёзд AIROOM (${credit} ★)`, quantity: '1.00', amount: { value: rub.toFixed(2), currency: 'RUB' }, vat_code: 1, payment_subject: 'service', payment_mode: 'full_payment' }],
        },
      } : {}),
    }
    const res = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotence-Key': randomUUID(), Authorization: ykAuth() },
      body: JSON.stringify(body),
    })
    const pay = await res.json().catch(() => null)
    if (!pay?.id || !pay?.confirmation?.confirmation_url) {
      req.log.error({ pay }, 'yookassa create failed')
      return reply.code(502).send({ error: 'YK_FAILED', message: 'Не удалось создать платёж, попробуйте позже' })
    }
    insertPayment.run(user.id, credit, rub, 'ЮKassa', 'Ожидание', pay.id, Date.now())
    return { confirmationUrl: pay.confirmation.confirmation_url }
  })

  /* вебхук ЮKassa (URL задаётся в кабинете: https://airoom-app.ru/api/billing/yk-webhook) */
  app.post('/api/billing/yk-webhook', async (req, reply) => {
    const id = req.body?.object?.id
    if (!id || !ykConfigured()) return { ok: true }
    // не доверяем телу вебхука — перепроверяем статус прямым запросом к ЮKassa
    const res = await fetch(`https://api.yookassa.ru/v3/payments/${id}`, { headers: { Authorization: ykAuth() } })
    const pay = await res.json().catch(() => null)
    const rec = findPaymentByYk.get(id)
    if (rec && rec.status === 'Ожидание') {
      if (pay?.status === 'succeeded') { updatePaymentStatus.run('Успешно', rec.id); addBalance.run(rec.stars, rec.user_id); req.log.info(`yk payment ${id}: +${rec.stars}★ user ${rec.user_id}`) }
      else if (pay?.status === 'canceled') updatePaymentStatus.run('Отменён', rec.id)
    }
    return { ok: true }
  })

  /* Robokassa ResultURL — серверное подтверждение оплаты (в кабинете указать метод GET).
     URL: https://airoom-app.ru/api/billing/robo-result
     Подпись: md5(OutSum:InvId:Пароль#2). При успехе зачисляем звёзды и отвечаем OK{InvId}. */
  app.all('/api/billing/robo-result', async (req, reply) => {
    if (!roboConfigured()) return reply.code(400).send('disabled')
    const q = { ...(typeof req.body === 'object' && req.body ? req.body : {}), ...(req.query || {}) }
    const outSum = String(q.OutSum ?? q.outSum ?? '')
    const invId = String(q.InvId ?? q.invId ?? '')
    const sig = String(q.SignatureValue ?? q.signatureValue ?? '')
    if (!outSum || !invId || sig.toLowerCase() !== md5(`${outSum}:${invId}:${ROBO_PASS2}`).toLowerCase()) {
      req.log.warn({ invId }, 'robokassa: bad signature')
      return reply.code(400).send('bad sign')
    }
    const rec = findPaymentById.get(Number(invId))
    if (rec && rec.method === 'Robokassa' && rec.status === 'Ожидание') {
      updatePaymentStatus.run('Успешно', rec.id)
      if (rec.purpose && String(rec.purpose).startsWith('sub:')) {
        // оплата подписки «Для организаций» — активируем период вместо зачисления звёзд
        const planId = Number(String(rec.purpose).slice(4))
        if (getOrgPlan.get(planId)) { activateSubscription(rec.user_id, planId); req.log.info(`robokassa payment ${invId}: subscription plan ${planId} user ${rec.user_id}`) }
      } else {
        addBalance.run(rec.stars, rec.user_id)
        req.log.info(`robokassa payment ${invId}: +${rec.stars}★ user ${rec.user_id}`)
      }
    }
    return reply.send(`OK${invId}`)
  })

  /* Возврат пользователя из Robokassa (браузерный редирект на страницу баланса) */
  app.all('/api/billing/robo-success', async (_req, reply) => reply.redirect(`${FRONTEND_URL}/app/billing?status=success`))
  app.all('/api/billing/robo-fail', async (_req, reply) => reply.redirect(`${FRONTEND_URL}/app/billing?status=fail`))

  /* списание за генерацию (атомарно) */
  app.post('/api/billing/spend', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const cost = Math.round(Number(req.body?.cost))
    if (!Number.isFinite(cost) || cost < 0 || cost > 1000) return reply.code(400).send({ error: 'BAD_COST' })
    if (cost > 0) {
      const r = chargeStars(user.id, cost) // сначала лимит подписки, затем баланс
      if (!r.ok) return reply.code(402).send({ error: 'INSUFFICIENT', message: 'Недостаточно звёзд — пополните баланс', balance: user.balance })
    }
    insertOperation.run({
      user_id: user.id, pid: null, tool_id: String(req.body?.toolId || ''), tool_name: String(req.body?.toolName || ''),
      kind: String(req.body?.kind || 'image'), cost, status: 'Успешно', prompt: null, params: null, src_images: null, result_image: null, created_at: Date.now(),
    })
    const fresh = findUserById.get(user.id)
    return { balance: fresh.balance }
  })

  /* списания постранично (для профиля) — без сообщений «Чата с ИИ» */
  app.get('/api/billing/operations', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const limit = Math.min(Math.max(Number(req.query?.limit ?? 25), 1), 100)
    const offset = Math.max(Number(req.query?.offset ?? 0), 0)
    return { operations: listUserOpsPage.all(user.id, limit, offset), total: countUserOpsNonChat.get(user.id).n }
  })

  /* пополнения постранично (для страницы тарифов) */
  app.get('/api/billing/payments', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const limit = Math.min(Math.max(Number(req.query?.limit ?? 15), 1), 100)
    const offset = Math.max(Number(req.query?.offset ?? 0), 0)
    return { payments: listUserPaymentsPage.all(user.id, limit, offset), total: countUserPayments.get(user.id).n }
  })

  /* история пополнений и операций + сводка */
  app.get('/api/billing/history', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    return {
      balance: user.balance,
      totalOperations: countOperations.get(user.id).n,
      payments: listPayments.all(user.id),
      operations: listOperations.all(user.id),
    }
  })
}
