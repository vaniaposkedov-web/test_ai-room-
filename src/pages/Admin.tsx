import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  Shield, Lock, Save, Check, LogOut, Database, BarChart3, MessageSquareText,
  Wallet, ListChecks, Star, Inbox, Loader2, AlertTriangle, Bot, Route, Sparkles,
} from 'lucide-react'
import { loadSettings, saveSettings, type AISettings } from '@/workspace/settings'
import { adminLogin, prefetchAdmin } from '@/admin/api'
import { fetchAdminConfig } from '@/lib/config'
import { initYandexMetrika } from '@/lib/ym'
import DatabaseSection from '@/admin/sections/DatabaseSection'
import MetrikaSection from '@/admin/sections/MetrikaSection'
import PromptsSection from '@/admin/sections/PromptsSection'
import FinanceSection from '@/admin/sections/FinanceSection'
import OperationsSection from '@/admin/sections/OperationsSection'
import StarsSection from '@/admin/sections/StarsSection'
import LeadsSection from '@/admin/sections/LeadsSection'
import ErrorsSection from '@/admin/sections/ErrorsSection'
import ChatSection from '@/admin/sections/ChatSection'
import PromptTraceSection from '@/admin/sections/PromptTraceSection'
import GitSection from '@/admin/sections/GitSection'

const ADMIN_LOGIN = 'admin'
const AUTH_KEY = 'airoom_admin_auth_v2' // v2: вход теперь получает токен с сервера (сброс старых сессий)

const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage: 'linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
const NAV = [
  { id: 'database', label: 'База данных', icon: Database },
  { id: 'metrika', label: 'Метрика', icon: BarChart3 },
  { id: 'prompts', label: 'Промты', icon: MessageSquareText },
  { id: 'chat', label: 'Чат', icon: Bot },
  { id: 'finance', label: 'Финансы', icon: Wallet },
  { id: 'operations', label: 'Операции', icon: ListChecks },
  { id: 'stars', label: 'Звёзды', icon: Star },
  { id: 'leads', label: 'Заявки', icon: Inbox },
  { id: 'errors', label: 'Ошибки', icon: AlertTriangle },
  { id: 'trace', label: 'Ход промтов', icon: Route },
  { id: 'git', label: 'Гит', icon: Sparkles },
] as const
type SectionId = (typeof NAV)[number]['id']

export default function Admin() {
  const [authed, setAuthed] = useState(sessionStorage.getItem(AUTH_KEY) === '1')
  const [login, setLogin] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState(false)
  const [busy, setBusy] = useState(false)

  const [settings, setSettings] = useState<AISettings>(loadSettings())
  const [active, setActive] = useState<SectionId>('database')
  const [focusUserId, setFocusUserId] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)

  const token = settings.serverToken
  // токен сохраняем сразу — он нужен всем разделам и должен переживать перезагрузку
  const setToken = (t: string) => setSettings((s) => { const next = { ...s, serverToken: t }; saveSettings(next); return next })

  /* ОБЩИЙ АККАУНТ: тянем серверный конфиг (промты/модели/этапы/лимит токенов/метрика/курс)
     и применяем на ЛЮБОМ устройстве — сервер единый источник правды, localStorage лишь кэш. */
  const pullConfig = async (tkn: string) => {
    try {
      const cfg = await fetchAdminConfig(tkn)
      setSettings((s) => {
        const next: AISettings = {
          ...s,
          serverToken: tkn,
          promptOverrides: cfg.promptOverrides ?? {},
          systemOverrides: cfg.systemOverrides ?? {},
          toolModels: cfg.toolModels ?? {},
          toolCost: cfg.toolCost ?? {},
          stageCost: cfg.stageCost ?? {},
          stages: Object.fromEntries(Object.entries(cfg.stages ?? {}).map(([k, v]) => [k, { model: v.model ?? '', prompt: v.prompt ?? '', cost: 0 }])),
          models: { vision: cfg.models?.vision ?? '', text: cfg.models?.text ?? '', image: cfg.models?.image ?? '' },
          maxTokens: typeof cfg.maxTokens === 'number' && cfg.maxTokens > 0 ? cfg.maxTokens : s.maxTokens,
          ym: typeof cfg.ym === 'string' ? cfg.ym : s.ym,
          starRate: typeof cfg.starRate === 'number' && cfg.starRate > 0 ? cfg.starRate : s.starRate,
          plans: Array.isArray(cfg.plans) && cfg.plans.length ? cfg.plans : s.plans,
          chatSystem: typeof cfg.chatSystem === 'string' ? cfg.chatSystem : s.chatSystem,
          chatMarkup: typeof cfg.chatMarkup === 'number' && cfg.chatMarkup > 0 ? cfg.chatMarkup : s.chatMarkup,
          chatMinStars: typeof cfg.chatMinStars === 'number' && cfg.chatMinStars >= 1 ? cfg.chatMinStars : s.chatMinStars,
          chatMaxChats: typeof cfg.chatMaxChats === 'number' && cfg.chatMaxChats >= 1 ? cfg.chatMaxChats : s.chatMaxChats,
          chatVisible: Array.isArray(cfg.chatVisible) ? cfg.chatVisible : s.chatVisible,
          antifraud: { ...s.antifraud, ...(cfg.antifraud && typeof cfg.antifraud === 'object' ? cfg.antifraud : {}) },
          git: { ...s.git, ...(cfg.git && typeof cfg.git === 'object' ? cfg.git : {}) },
        }
        saveSettings(next)
        return next
      })
    } catch { /* офлайн/ошибка — остаёмся на локальном кэше */ }
  }

  // вход: пароль → ADMIN_TOKEN, затем сразу тянем общий конфиг с сервера (одинаково на всех устройствах)
  const doLogin = async () => {
    if (login.trim() !== ADMIN_LOGIN) { setErr(true); return }
    setBusy(true); setErr(false)
    try {
      const tkn = await adminLogin(pass)
      setToken(tkn)
      prefetchAdmin(tkn) // греем данные всех секций — страницы открываются уже загруженными
      await pullConfig(tkn)
      sessionStorage.setItem(AUTH_KEY, '1'); setAuthed(true)
    } catch { setErr(true) }
    finally { setBusy(false) }
  }

  // уже авторизованы (sessionStorage) и есть токен — подтянуть свежий общий конфиг при загрузке страницы
  useEffect(() => { if (authed && token) { prefetchAdmin(token); pullConfig(token) } }, []) // eslint-disable-line
  const logout = () => { sessionStorage.removeItem(AUTH_KEY); setAuthed(false); setLogin(''); setPass('') }
  const save = () => { saveSettings(settings); initYandexMetrika(settings.ym); setSaved(true); setTimeout(() => setSaved(false), 1800) }

  const goTo = (id: SectionId) => { setActive(id); setFocusUserId(null) }
  const onOpenMetrika = (userId: number) => { setFocusUserId(userId); setActive('metrika') }

  /* ── ВХОД ── */
  if (!authed) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white font-['Onest'] px-4" style={GRID_BG}>
        <div className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#242424] p-7">
          <div className="w-12 h-12 rounded-2xl bg-[#F5C800]/15 border border-[#F5C800]/30 flex items-center justify-center mb-4"><Shield size={22} className="text-[#F5C800]" /></div>
          <h1 className="font-['Unbounded'] font-bold text-xl mb-1">Админ-панель</h1>
          <p className="text-white/45 text-sm mb-5">Вход только для администратора</p>
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2.5"><Shield size={15} className="text-white/30" /><input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин" className="flex-1 bg-transparent text-sm outline-none" /></div>
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2.5"><Lock size={15} className="text-white/30" /><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doLogin()} placeholder="Пароль" className="flex-1 bg-transparent text-sm outline-none" /></div>
          </div>
          {err && <div className="text-[#EF4444] text-[12px] mt-2">Неверный логин или пароль</div>}
          <button onClick={doLogin} disabled={busy} className="mt-5 w-full bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-50">{busy ? <Loader2 size={15} className="animate-spin" /> : 'Войти'}</button>
          <Link to="/app" className="block text-center text-[12px] text-white/35 mt-4 hover:text-white">← Вернуться в рабочую область</Link>
        </div>
      </div>
    )
  }

  /* ── ПАНЕЛЬ ── */
  return (
    <div className="min-h-screen text-white font-['Onest']" style={GRID_BG}>
      {/* top bar */}
      <div className="border-b border-white/[0.08] bg-[#1c1c1c]/90 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5"><Shield size={18} className="text-[#F5C800]" /><span className="font-['Unbounded'] font-bold">AIROOM · Админ</span></div>
          <div className="flex items-center gap-2">
            <button onClick={save} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm px-4 py-2 rounded-xl hover:bg-[#e0b400] transition-colors">{saved ? <Check size={15} /> : <Save size={15} />} {saved ? 'Сохранено' : 'Сохранить'}</button>
            <button onClick={logout} className="flex items-center gap-1.5 border border-white/10 text-white/60 text-sm px-3 py-2 rounded-xl hover:text-white"><LogOut size={15} /></button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex gap-6">
        {/* sidebar (desktop) */}
        <aside className="hidden md:block w-52 shrink-0">
          <nav className="sticky top-24 space-y-1">
            {NAV.map((n) => {
              const on = active === n.id
              return (
                <button key={n.id} onClick={() => goTo(n.id)} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors" style={{ background: on ? 'rgba(245,200,0,0.08)' : 'transparent', color: on ? '#F5C800' : 'rgba(255,255,255,0.6)', border: `1px solid ${on ? 'rgba(245,200,0,0.3)' : 'transparent'}` }}>
                  <n.icon size={16} /> {n.label}
                </button>
              )
            })}
          </nav>
        </aside>

        {/* mobile nav */}
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#1c1c1c]/95 backdrop-blur-xl border-t border-white/[0.08] flex overflow-x-auto px-2 py-2 gap-1 [scrollbar-width:none]">
          {NAV.map((n) => {
            const on = active === n.id
            return <button key={n.id} onClick={() => goTo(n.id)} className="flex flex-col items-center gap-1 px-3 py-1.5 rounded-lg shrink-0 text-[10px]" style={{ color: on ? '#F5C800' : 'rgba(255,255,255,0.5)' }}><n.icon size={18} /> {n.label}</button>
          })}
        </div>

        {/* content */}
        <main className="flex-1 min-w-0 pb-24 md:pb-0">
          {active === 'database' && <DatabaseSection token={token} setToken={setToken} rate={settings.starRate} onOpenMetrika={onOpenMetrika} />}
          {active === 'metrika' && <MetrikaSection token={token} setToken={setToken} settings={settings} setSettings={setSettings} focusUserId={focusUserId} onClearFocus={() => setFocusUserId(null)} />}
          {active === 'prompts' && <PromptsSection settings={settings} setSettings={setSettings} />}
          {active === 'chat' && <ChatSection token={token} setToken={setToken} settings={settings} setSettings={setSettings} />}
          {active === 'finance' && <FinanceSection token={token} setToken={setToken} settings={settings} setSettings={setSettings} />}
          {active === 'operations' && <OperationsSection token={token} setToken={setToken} />}
          {active === 'stars' && <StarsSection token={token} setToken={setToken} settings={settings} setSettings={setSettings} />}
          {active === 'leads' && <LeadsSection token={token} setToken={setToken} />}
          {active === 'errors' && <ErrorsSection token={token} setToken={setToken} settings={settings} setSettings={setSettings} />}
          {active === 'trace' && <PromptTraceSection token={token} />}
          {active === 'git' && <GitSection token={token} settings={settings} setSettings={setSettings} />}
        </main>
      </div>
    </div>
  )
}
