import { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, useInView } from 'framer-motion'
import { ArrowRight, Sparkles, Star } from 'lucide-react'
import { useModal } from '@/components/ModalProvider'
import { useAuth } from '@/lib/auth'

/* Финальный конверсионный блок: регистрация → 25 ★ → первая карточка.
   Авторизованных ведём сразу в рабочую область. */
const perks = ['25 ★ бесплатно при регистрации', 'Без подписки и карты', 'Первая карточка за минуту']

export default function CTA() {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '-60px' })
  const { openRegister } = useModal()
  const navigate = useNavigate()
  const user = useAuth((s) => s.user)
  const start = () => (user ? navigate('/app') : openRegister())

  return (
    <section id="cta" className="py-28 px-6">
      <div className="max-w-screen-xl mx-auto">
        <motion.div ref={ref}
          initial={{ opacity: 0, y: 30, scale: .97 }}
          animate={inView ? { opacity: 1, y: 0, scale: 1 } : {}}
          transition={{ duration: .7, ease: [.22, 1, .36, 1] }}
          className="relative rounded-3xl overflow-hidden"
          style={{ background: '#FFE135' }}
        >
          {/* Decorative large bg text */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden select-none">
            <span className="font-display font-black text-[22vw] text-[#262626]/[0.04] leading-none whitespace-nowrap">
              AIROOM
            </span>
          </div>

          {/* Dot grid */}
          <div className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(rgba(38,38,38,.12) 1.5px, transparent 1.5px)',
              backgroundSize: '28px 28px',
            }}
          />

          <div className="relative z-10 text-center py-20 px-8">
            <motion.p
              initial={{ opacity: 0, y: 10 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: .15 }}
              className="text-[#262626]/50 text-sm font-semibold uppercase tracking-widest mb-5"
            >
              Готовы к росту?
            </motion.p>

            <motion.h2
              initial={{ opacity: 0, y: 18 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: .2 }}
              className="font-display font-black text-4xl sm:text-5xl lg:text-7xl text-[#262626] tracking-tight leading-[1.05] mb-6"
            >
              Карточки, которые<br />продают
            </motion.h2>

            <motion.p
              initial={{ opacity: 0, y: 12 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: .28 }}
              className="text-[#262626]/60 text-lg max-w-lg mx-auto mb-10"
            >
              Зарегистрируйтесь за минуту, получите 25 ★ на баланс и соберите
              первую карточку товара — бесплатно.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: .34 }}
              className="flex flex-col sm:flex-row gap-3 justify-center items-center mb-10"
            >
              <motion.button
                onClick={start}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.97 }}
                className="group flex items-center gap-2.5 bg-[#262626] text-white font-display font-bold text-base px-8 py-4 rounded-2xl shadow-[0_14px_40px_rgba(38,38,38,0.35)]"
              >
                <Sparkles size={17} className="text-[#FFE135]" />
                {user ? 'Открыть рабочую область' : 'Создать карточку бесплатно'}
                <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" />
              </motion.button>
              <span className="inline-flex items-center gap-1.5 text-[#262626]/70 text-sm font-semibold">
                <Star size={14} className="text-[#262626]" fill="currentColor" /> 25 ★ за регистрацию
              </span>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }} animate={inView ? { opacity: 1 } : {}} transition={{ delay: .44 }}
              className="flex items-center justify-center gap-6 flex-wrap"
            >
              {perks.map(p => (
                <span key={p} className="flex items-center gap-2 text-sm text-[#262626]/55">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#262626]/30" />
                  {p}
                </span>
              ))}
            </motion.div>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
