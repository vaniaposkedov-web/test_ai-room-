import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { Check, Sparkles, ArrowRight, Star, Crown } from 'lucide-react'
import { useModal } from '@/components/ModalProvider'
import { useAuth } from '@/lib/auth'
import { getBillingInfo } from '@/lib/billing'
// ОТКЛЮЧЕНО: подписки «Для организаций» (вернуть импорт fetchOrgPlans при включении)
import { type OrgPlan } from '@/lib/subscription'

/* ─────────────────────────────────
   Тарифы = пакеты звёзд (синхронны со страницей /app/billing, курс 1★ = 1₽)
───────────────────────────────── */
interface Plan {
  id: string
  name: string
  stars: number
  bonus: number
  price: string
  tagline: string
  features: string[]
  cta: string
  popular?: boolean
}

const PLANS: Plan[] = [
  {
    id: 'start',
    name: 'Старт',
    stars: 100,
    bonus: 0,
    price: '100 ₽',
    tagline: 'Попробовать все инструменты',
    features: [
      '100 звёзд на балансе',
      '≈ 25 генераций фото',
      'Все 10 AI-инструментов',
      'Форматы под WB и Ozon',
      'Без подписки — разовый пакет',
    ],
    cta: 'Купить пакет',
  },
  {
    id: 'studio',
    name: 'Студия',
    stars: 300,
    bonus: 30,
    price: '300 ₽',
    tagline: 'Для регулярных карточек',
    features: [
      '300 + 30 бонусных звёзд',
      '≈ 80 генераций фото',
      'Полная карточка: фото + обложки + SEO',
      'ИИ-фотомодель и инфографика',
      'История и избранное в профиле',
    ],
    cta: 'Выбрать «Студию»',
    popular: true,
  },
  {
    id: 'business',
    name: 'Бизнес',
    stars: 1000,
    bonus: 200,
    price: '1 000 ₽',
    tagline: 'Максимальная выгода для магазина',
    features: [
      '1000 + 200 бонусных звёзд',
      '≈ 300 генераций фото',
      'Самая низкая цена за звезду',
      'Хватит на целый каталог',
      'Приоритетная поддержка',
    ],
    cta: 'Купить пакет',
  },
]

export default function Plans() {
  const { openRegister } = useModal()
  const navigate = useNavigate()
  const user = useAuth((s) => s.user)
  // редактируемые в админке данные пакетов (название/звёзды/бонус/цена) тянем с сервера,
  // маркетинговые буллеты/описание оставляем из базового шаблона
  const [plans, setPlans] = useState<Plan[]>(PLANS)
  const [rate, setRate] = useState(1) // курс 1★ в ₽ — правится в админ-«Звёздах»
  // ОТКЛЮЧЕНО: подписки «Для организаций» — планы не загружаем, блок ниже скрыт (false &&)
  const [orgPlans] = useState<OrgPlan[]>([])
  // useEffect(() => { fetchOrgPlans().then(setOrgPlans).catch(() => {}) }, [])
  useEffect(() => {
    getBillingInfo().then((info) => {
      if (info.rate > 0) setRate(info.rate)
      setPlans(PLANS.map((base) => {
        const o = info.packages.find((p) => p.id === base.id)
        if (!o) return base
        return { ...base, name: o.name || base.name, stars: o.stars, bonus: o.bonus, price: `${Math.round(o.rub).toLocaleString('ru-RU')} ₽`, popular: !!o.popular, tagline: o.hint || base.tagline }
      }))
    }).catch(() => { /* офлайн — показываем базовые тарифы */ })
  }, [])
  // авторизованных ведём сразу к оплате пакета, гостей — в регистрацию
  const choose = () => (user ? navigate('/app/billing') : openRegister())
  return (
    <section id="pricing" className="relative py-24 px-6 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-25 pointer-events-none" />
      <div
        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] pointer-events-none"
        style={{ background: 'radial-gradient(ellipse, rgba(255,225,53,0.06) 0%, transparent 70%)', filter: 'blur(50px)' }}
      />

      <div className="relative z-10 max-w-6xl mx-auto">
        {/* Heading */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6 }}
          className="text-center mb-14"
        >
          <div className="badge mx-auto mb-5">
            <Sparkles size={11} /> Тарифы
          </div>
          <h2 className="font-display font-black text-4xl md:text-5xl text-white leading-tight">
            Простые тарифы <span className="text-gradient">без подписки</span>
          </h2>
          <p className="text-white/60 mt-5 max-w-md mx-auto">
            25 ★ — бесплатно при регистрации. Дальше — разовые пакеты звёзд, курс 1 ★ = {rate.toLocaleString('ru-RU')} ₽. Звёзды не сгорают.
          </p>
        </motion.div>

        {/* Cards */}
        <div className="grid md:grid-cols-3 gap-5 items-start">
          {plans.map((plan, i) => (
            <motion.div
              key={plan.id}
              initial={{ opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ delay: i * 0.1, duration: 0.5 }}
              className={`relative rounded-3xl p-7 flex flex-col ${
                plan.popular
                  ? 'bg-[#1A1A1A] border-2 border-[#FFE135]/60 md:-translate-y-3 shadow-[0_0_40px_rgba(255,225,53,0.12)]'
                  : 'bg-[#1A1A1A] border border-white/[0.08]'
              }`}
            >
              {plan.popular && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#FFE135] text-[#262626] text-[11px] font-black uppercase tracking-widest px-3 py-1 rounded-full">
                  Популярный
                </div>
              )}

              <div className="font-display font-bold text-white text-lg">{plan.name}</div>
              <div className="text-[12px] text-white/40 mb-5">{plan.tagline}</div>

              <div className="flex items-center gap-2 mb-1.5">
                <span className="font-display font-black text-2xl text-[#FFE135]">{plan.stars}</span>
                <Star size={16} className="text-[#FFE135]" fill="currentColor" />
                {plan.bonus > 0 && <span className="text-[13px] font-bold text-[#22C55E]">+{plan.bonus} бонус</span>}
              </div>
              <div className="flex items-baseline gap-1.5 mb-6">
                <span className="font-display font-black text-3xl text-white">{plan.price}</span>
                <span className="text-sm text-white/35">разово</span>
              </div>

              <ul className="space-y-3 mb-7 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <div className="w-5 h-5 rounded-md bg-[#FFE135]/15 border border-[#FFE135]/30 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Check size={11} className="text-[#FFE135]" strokeWidth={3} />
                    </div>
                    <span className="text-[13px] text-white/70 leading-snug">{f}</span>
                  </li>
                ))}
              </ul>

              <motion.button
                onClick={choose}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                className={`w-full py-3.5 rounded-xl font-display font-bold flex items-center justify-center gap-2 transition-colors ${
                  plan.popular
                    ? 'bg-brand-yellow text-brand-dark'
                    : 'bg-white/[0.06] text-white border border-white/10 hover:border-[#FFE135]/40'
                }`}
              >
                {plan.cta}
                <ArrowRight size={17} />
              </motion.button>
            </motion.div>
          ))}
        </div>

        {/* ОТКЛЮЧЕНО: блок подписки «Для организаций» — false && скрывает рендер (вернуть при включении фичи) */}
        {false && (
        <motion.div
          initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.6 }}
          className="relative mt-12 rounded-[28px] overflow-hidden border border-[#FFE135]/20 bg-[#1A1A1A]"
        >
          {/* фирменное свечение внутри блока */}
          <div className="pointer-events-none absolute -top-32 -right-24 w-[480px] h-[480px] rounded-full bg-[#FFE135]/[0.06] blur-3xl" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#FFE135]/50 to-transparent" />

          <div className="relative grid lg:grid-cols-[1fr_1.15fr] gap-8 lg:gap-10 p-7 sm:p-10 items-center">
            {/* Левая часть: суть предложения */}
            <div>
              <div className="badge mb-5"><Crown size={11} /> Для организаций</div>
              <h3 className="font-display font-black text-3xl md:text-4xl text-white leading-tight tracking-tight">
                Подписка с лимитом расходов — <span className="text-gradient">выгода до 55%</span>
              </h3>
              <p className="text-white/55 mt-4 text-[15px] leading-relaxed max-w-md">
                Фиксированная цена в месяц и общий лимит звёзд на команду. Для магазинов с большим потоком карточек.
              </p>
              <ul className="mt-6 space-y-3">
                {['Лимит расходов в ★ — списания идут из него, баланс не тратится', 'Условия подбираем индивидуально под ваши объёмы', 'Оплата по счёту для юрлиц и самозанятых'].map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-md bg-[#FFE135]/15 border border-[#FFE135]/30 flex items-center justify-center shrink-0 mt-0.5"><Check size={11} className="text-[#FFE135]" strokeWidth={3} /></span>
                    <span className="text-[13.5px] text-white/70 leading-snug">{f}</span>
                  </li>
                ))}
              </ul>
              <motion.button
                onClick={() => (user ? navigate('/app/subscription') : openRegister())}
                whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
                className="mt-8 flex items-center justify-center gap-2 bg-brand-yellow text-brand-dark font-display font-bold px-7 py-3.5 rounded-xl shadow-[0_0_28px_rgba(255,225,53,0.25)]"
              >
                Подключить подписку <ArrowRight size={17} />
              </motion.button>
            </div>

            {/* Правая часть: мини-карточки планов */}
            <div className="grid sm:grid-cols-3 gap-3">
              {orgPlans.map((p, i) => {
                const mid = i === 1
                return (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.15 + i * 0.08 }}
                    className={`relative rounded-2xl p-5 flex flex-col ${mid ? 'bg-[#141414] border-2 border-[#FFE135]/55 sm:-translate-y-2 shadow-[0_0_32px_rgba(255,225,53,0.10)]' : 'bg-[#141414] border border-white/[0.07]'}`}
                  >
                    {p.discount > 0 && (
                      <span className={`absolute -top-2.5 right-4 rounded-full text-[10.5px] font-black px-2.5 py-0.5 ${mid ? 'bg-[#FFE135] text-[#262626]' : 'bg-[#22C55E]/15 border border-[#22C55E]/30 text-[#22C55E]'}`}>−{p.discount}%</span>
                    )}
                    <div className="font-display font-bold text-white text-[15px]">{p.name}</div>
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="font-display font-black text-[22px] text-white leading-none">{p.priceRub.toLocaleString('ru-RU')}</span>
                      <span className="text-[12px] text-white/40">₽/мес</span>
                    </div>
                    <div className="mt-2.5 inline-flex items-center gap-1.5">
                      <Star size={12} className="text-[#FFE135]" fill="currentColor" />
                      <span className="text-[13px] font-bold text-[#FFE135] tabular-nums">{p.starsLimit.toLocaleString('ru-RU')} ★</span>
                      <span className="text-[11.5px] text-white/40">/ мес</span>
                    </div>
                    <div className="mt-4 pt-3 border-t border-white/[0.06] text-[11px] text-white/40 leading-snug">
                      ≈ {p.starsLimit > 0 ? (p.priceRub / p.starsLimit).toFixed(2).replace('.', ',') : '—'} ₽ за звезду
                    </div>
                  </motion.div>
                )
              })}
              {orgPlans.length === 0 && (
                <div className="sm:col-span-3 rounded-2xl border border-white/[0.07] bg-[#141414] p-6 text-center text-[13px] text-white/40">Условия подписки — по запросу</div>
              )}
            </div>
          </div>
        </motion.div>
        )}
      </div>
    </section>
  )
}
