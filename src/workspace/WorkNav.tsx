import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Star, Plus, LogOut, LayoutGrid, Wallet, UserRound, LifeBuoy } from 'lucide-react'
import { useStudio } from '@/workspace/studioStore'
import { useAuth } from '@/lib/auth'
import SupportModal from '@/workspace/SupportModal'

const NAV = [
  { to: '/app', label: 'Инструменты', icon: LayoutGrid },
  { to: '/app/billing', label: 'Тарифы', icon: Wallet },
  { to: '/app/profile', label: 'Профиль', icon: UserRound },
]

/* Верхняя панель платформы: ширина контейнера совпадает с контентом страниц (max-w-5xl).
   Мобильная нижняя панель — ОТДЕЛЬНЫЙ fixed-элемент вне <nav>: вложенный fixed внутри
   backdrop-filter в Safari/Chrome позиционируется относительно родителя и «уезжает». */
export default function WorkNav() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const balance = useStudio((s) => s.balance)
  const user = useAuth((s) => s.user)
  const signOut = useAuth((s) => s.signOut)
  const [supportOpen, setSupportOpen] = useState(false)

  return (
    <>
    <nav className="fixed top-0 inset-x-0 z-[1000] bg-[#1c1c1c]/85 backdrop-blur-xl border-b border-white/[0.08]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link to="/app" className="font-['Unbounded'] font-black text-xl tracking-tight shrink-0">
          <span className="text-[#F5C800]">AI</span><span className="text-white">ROOM</span>
        </Link>

        {/* разделы платформы — активный фон плавно «переезжает» (layoutId) */}
        <div className="hidden md:flex items-center gap-1">
          {NAV.map((n) => {
            const active = pathname === n.to
            return (
              <Link key={n.to} to={n.to}
                className="relative flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm transition-colors"
                style={{ color: active ? '#F5C800' : 'rgba(255,255,255,0.6)' }}>
                {active && (
                  <motion.span layoutId="appnav-top"
                    className="absolute inset-0 rounded-xl bg-[#F5C800]/[0.10] border border-[#F5C800]/15"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
                )}
                <n.icon size={15} className="relative z-10" />
                <span className="relative z-10">{n.label}</span>
              </Link>
            )
          })}
          <button onClick={() => setSupportOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm text-white/60 hover:text-[#F5C800] transition-colors">
            <LifeBuoy size={15} /> Поддержка
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* баланс → пополнение */}
          <button onClick={() => navigate('/app/billing')} title="Пополнить баланс"
            className="flex items-center gap-1.5 bg-white/[0.04] border border-white/10 rounded-xl pl-2.5 pr-1 py-1.5 hover:border-[#F5C800]/40 transition-colors">
            <span className="flex items-center gap-1 font-bold text-[#F5C800] text-sm tabular-nums">{balance} <Star size={12} fill="currentColor" /></span>
            <span className="w-6 h-6 rounded-lg bg-[#F5C800]/15 text-[#F5C800] flex items-center justify-center"><Plus size={13} /></span>
          </button>
          {user && (
            <button onClick={() => { signOut(); navigate('/') }} title="Выйти"
              className="flex items-center justify-center w-9 h-9 rounded-xl border border-white/10 text-white/55 hover:text-white hover:border-white/25 transition-colors">
              <LogOut size={15} />
            </button>
          )}
        </div>
      </div>

    </nav>

    {/* мобильная навигация — плавающая «стеклянная» капсула в стиле iOS (как на референсе):
        матовое стекло, контент просвечивает сквозь панель; активный пункт — широкая
        скруглённая «таблетка». Отдельный fixed-слой → стабильно держится у низа + safe-area. */}
    <div
      className="md:hidden fixed inset-x-0 z-[1001] flex justify-center px-4 pointer-events-none"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 14px)' }}
    >
      <div
        className="pointer-events-auto flex items-center gap-1 rounded-full p-1.5 border border-white/15"
        style={{
          background: 'rgba(255,255,255,0.07)',
          backdropFilter: 'blur(28px) saturate(180%)',
          WebkitBackdropFilter: 'blur(28px) saturate(180%)',
          boxShadow: '0 10px 34px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.3), inset 0 -1px 0 rgba(0,0,0,0.25)',
        }}
      >
        {NAV.map((n) => {
          const active = pathname === n.to
          return (
            <Link key={n.to} to={n.to} aria-label={n.label}
              className="relative flex items-center justify-center rounded-full w-[68px] h-12">
              {active && (
                <motion.span layoutId="appnav-bottom"
                  className="absolute inset-0 rounded-full bg-[#F5C800]/15 border border-[#F5C800]/25"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)' }} />
              )}
              <n.icon size={20} className="relative z-10 transition-colors duration-200"
                style={{ color: active ? '#F5C800' : 'rgba(255,255,255,0.55)' }} />
            </Link>
          )
        })}
        <button onClick={() => setSupportOpen(true)} aria-label="Поддержка"
          className="relative flex items-center justify-center rounded-full w-[68px] h-12">
          <LifeBuoy size={20} className="relative z-10 transition-colors duration-200" style={{ color: 'rgba(255,255,255,0.55)' }} />
        </button>
      </div>
    </div>

    <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
    </>
  )
}

/* Кнопка «Назад» внутри контента страницы (мастера, подстраницы) */
export function PageBack({ to = '/app', label = 'Назад' }: { to?: string; label?: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-sm text-white/65 hover:border-[#F5C800]/40 hover:text-[#F5C800] transition-colors">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg>
      {label}
    </Link>
  )
}
