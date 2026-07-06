/* ─────────────────────────────────
   Подписка «Для организаций» (модель как у Zveno):
   фиксированная цена ₽/мес → лимит расходов в ★ на период (30 дней) со скидкой к обычному курсу.
   Генерации списываются СНАЧАЛА из лимита подписки, затем из личного баланса (chargeStars в db.js).
   Оплата: тестовый режим — активация сразу; Robokassa — платёж с purpose 'sub:<planId>',
   активация в robo-result (billing.js). Отмена — действует до конца оплаченного периода.
   Админ: CRUD планов + выдача/продление подписок вручную (оплата по счёту для юрлиц).
───────────────────────────────── */
import {
  listOrgPlans, getOrgPlan, insertOrgPlan, updateOrgPlan, deleteOrgPlan,
  getActiveSub, activateSubscription, setSubStatus, setSubEnds, getSubById, listSubscriptionsAdmin,
  insertPayment, findUserById, findUserByEmail, db,
} from './db.js'

const parseFeatures = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.map(String) : [] } catch { return [] } }
const publicPlan = (p) => ({ id: p.id, name: p.name, priceRub: p.price_rub, starsLimit: p.stars_limit, discount: p.discount, features: parseFeatures(p.features) })
const subView = (s) => s ? ({
  id: s.id, planId: s.plan_id, planName: s.plan_name, priceRub: s.price_rub, discount: s.discount,
  status: s.status, spent: s.spent_stars, limit: s.stars_limit, left: Math.max(0, s.stars_limit - s.spent_stars),
  startsAt: s.starts_at, endsAt: s.ends_at,
}) : null

const findUserByPublicId = db.prepare('SELECT * FROM users WHERE public_id = ?')

export function registerSubscriptionRoutes(app, { auth, adminTokenOk, liveBilling, roboPaymentUrl }) {
  const adminGuard = (req, reply) => { if (!adminTokenOk(req)) { reply.code(403).send({ error: 'FORBIDDEN' }); return false } return true }

  /* ── публично: активные планы (лендинг + страница подписки) ── */
  app.get('/api/subscription/plans', async () => ({ plans: listOrgPlans.all().filter((p) => p.active).map(publicPlan) }))

  /* ── моя подписка ── */
  app.get('/api/subscription/mine', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    return { sub: subView(getActiveSub(user.id)) }
  })

  /* ── оформить / сменить план ── */
  app.post('/api/subscription/subscribe', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const plan = getOrgPlan.get(Number(req.body?.planId))
    if (!plan || !plan.active) return reply.code(400).send({ error: 'BAD_PLAN', message: 'План не найден' })

    if (!liveBilling()) {
      // тестовый режим (провайдер оплаты не подключён): активируем сразу
      insertPayment.run(user.id, 0, plan.price_rub, 'Подписка (тест)', 'Успешно', null, Date.now())
      const sub = activateSubscription(user.id, plan.id)
      return { dev: true, sub: subView(sub) }
    }
    // Robokassa: платёж с назначением sub:<planId> — активация после ResultURL
    const url = roboPaymentUrl && roboPaymentUrl(user, {
      rub: plan.price_rub, description: `AIROOM: подписка «${plan.name}» (30 дней)`, purpose: `sub:${plan.id}`,
    })
    if (!url) return reply.code(503).send({ error: 'PAY_UNAVAILABLE', message: 'Оплата временно недоступна' })
    return { confirmationUrl: url }
  })

  /* ── отменить (действует до конца оплаченного периода) ── */
  app.post('/api/subscription/cancel', async (req, reply) => {
    const user = auth(req)
    if (!user) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    const sub = getActiveSub(user.id)
    if (!sub) return reply.code(404).send({ error: 'NO_SUB', message: 'Активной подписки нет' })
    setSubStatus.run('cancelled', sub.id)
    return { sub: subView(getActiveSub(user.id)) }
  })

  /* ── админ: планы ── */
  app.get('/api/admin/org-plans', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    return { plans: listOrgPlans.all().map((p) => ({ ...publicPlan(p), active: !!p.active, sort: p.sort })) }
  })
  app.post('/api/admin/org-plans', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    const b = req.body || {}
    const name = String(b.name || '').trim().slice(0, 60)
    const price = Math.max(0, Math.round(Number(b.priceRub) || 0))
    const limit = Math.max(0, Math.round(Number(b.starsLimit) || 0))
    const discount = Math.min(99, Math.max(0, Math.round(Number(b.discount) || 0)))
    const features = JSON.stringify((Array.isArray(b.features) ? b.features : []).map(String).slice(0, 10))
    const active = b.active === false ? 0 : 1
    const sort = Math.round(Number(b.sort) || 0)
    if (!name || price <= 0 || limit <= 0) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Название, цена и лимит обязательны' })
    if (b.id) updateOrgPlan.run(name, price, limit, discount, features, active, sort, Number(b.id))
    else insertOrgPlan.run(name, price, limit, discount, features, active, sort, Date.now())
    return { plans: listOrgPlans.all().map((p) => ({ ...publicPlan(p), active: !!p.active, sort: p.sort })) }
  })
  app.delete('/api/admin/org-plans/:id', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    deleteOrgPlan.run(Number(req.params.id))
    return { ok: true }
  })

  /* ── админ: подписчики ── */
  app.get('/api/admin/subscriptions', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    const now = Date.now()
    return {
      subscriptions: listSubscriptionsAdmin.all().map((s) => ({
        id: s.id, userId: s.user_id, userPublicId: s.user_public_id, userName: s.user_name, userEmail: s.user_email,
        planName: s.plan_name, priceRub: s.price_rub, status: s.ends_at <= now && s.status !== 'expired' ? 'expired' : s.status,
        spent: s.spent_stars, limit: s.stars_limit, startsAt: s.starts_at, endsAt: s.ends_at, createdAt: s.created_at,
      })),
    }
  })
  /* выдать/продлить подписку вручную (индивидуальные договорённости, оплата по счёту).
     user — public_id, email или внутренний id. Либо planId (готовый план), либо custom
     {name, priceRub, starsLimit, discount} — персональные условия для этого пользователя. */
  app.post('/api/admin/subscriptions', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    const b = req.body || {}
    const key = String(b.user || '').trim()
    const user = findUserByPublicId.get(key) || findUserByEmail.get(key.toLowerCase()) || (/^\d+$/.test(key) ? findUserById.get(Number(key)) : null)
    if (!user) return reply.code(404).send({ error: 'USER_NOT_FOUND', message: 'Пользователь не найден (ID, public ID или почта)' })
    const days = Math.min(366, Math.max(1, Math.round(Number(b.days) || 30)))
    let sub
    if (b.custom && typeof b.custom === 'object') {
      const c = b.custom
      const starsLimit = Math.max(1, Math.round(Number(c.starsLimit) || 0))
      if (!starsLimit) return reply.code(400).send({ error: 'BAD_INPUT', message: 'Укажите лимит расходов (★)' })
      sub = activateSubscription(user.id, 0, days, {
        name: String(c.name || 'Индивидуальный').trim().slice(0, 60) || 'Индивидуальный',
        priceRub: Math.max(0, Math.round(Number(c.priceRub) || 0)),
        starsLimit,
        discount: Math.min(99, Math.max(0, Math.round(Number(c.discount) || 0))),
      })
    } else {
      const plan = getOrgPlan.get(Number(b.planId))
      if (!plan) return reply.code(400).send({ error: 'BAD_PLAN', message: 'План не найден' })
      sub = activateSubscription(user.id, plan.id, days)
    }
    insertPayment.run(user.id, 0, 0, 'Подписка (вручную)', 'Успешно', null, Date.now())
    return { sub: subView(sub) }
  })
  /* продлить (+days) или сменить статус существующей */
  app.patch('/api/admin/subscriptions/:id', async (req, reply) => {
    if (!adminGuard(req, reply)) return
    const sub = getSubById.get(Number(req.params.id))
    if (!sub) return reply.code(404).send({ error: 'NOT_FOUND' })
    const b = req.body || {}
    if (b.extendDays) {
      const days = Math.min(366, Math.max(1, Math.round(Number(b.extendDays))))
      setSubEnds.run(Math.max(sub.ends_at, Date.now()) + days * 86_400_000, 'active', sub.id)
    } else if (['active', 'cancelled', 'expired'].includes(b.status)) {
      setSubStatus.run(b.status, sub.id)
    }
    return { ok: true }
  })
}
