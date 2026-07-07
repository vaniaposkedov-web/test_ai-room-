import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  User, Mail, Star, Calendar, ShieldCheck, KeyRound, LogOut,
  Check, Loader2, Image as ImageIcon, FileText, BarChart3, Heart, Save, MessageSquare,
  X, Download, Copy, Sparkles, History, Maximize2, ChevronDown, LayoutTemplate, Info, Play, Coins,
} from 'lucide-react'
import StudioToast from '@/workspace/StudioToast'
import ImageZoom from '@/workspace/ImageZoom'
import { useStudio, type GenItem } from '@/workspace/studioStore'
import {
  useAuth, fmtPhone, isValidPhone, isRussianEmail, updateProfile, changePassword,
  attachEmailRequest, confirmAttachEmail, api, mySupport, type AuthUser, type SupportRequest,
} from '@/lib/auth'
import { getOperationsPage, fmtDateTime, type Operation } from '@/lib/billing'
import { freshVideoUrl } from '@/lib/ai'
import { getTool } from '@/workspace/tools'
import AppFooter from '@/components/AppFooter'

/* способ регистрации аккаунта */
const regMethod = (u: AuthUser) => (u.via?.max ? 'MAX (мессенджер)' : u.via?.vk ? 'VK ID' : 'Почта и пароль')

const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}

export default function Profile() {
  const user = useAuth((s) => s.user)
  const signOut = useAuth((s) => s.signOut)
  const balance = useStudio((s) => s.balance)
  const stats = useStudio((s) => s.stats)
  const history = useStudio((s) => s.history)
  const toggleLike = useStudio((s) => s.toggleLike)
  const setToast = useStudio((s) => s.setToast)

  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ? fmtPhone(user.phone) : '')
  const [savingData, setSavingData] = useState(false)
  const [ops, setOps] = useState<Operation[]>([])
  const [totalOps, setTotalOps] = useState(0)
  const [opsBusy, setOpsBusy] = useState(false)
  const [supportReqs, setSupportReqs] = useState<SupportRequest[]>([])
  const [gensShown, setGensShown] = useState(12)   // «Мои генерации»: первые 12, далее +10
  const [statModal, setStatModal] = useState<'total' | 'liked' | 'gallery' | null>(null)
  // мои генерации: табы + модалка карточки + полноэкранный просмотр фото
  const [genTab, setGenTab] = useState<'all' | 'liked'>('all')
  const [openGen, setOpenGen] = useState<GenItem | null>(null)
  const [zoomSrc, setZoomSrc] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({}) // раскрытие блоков модалки (по умолчанию открыты)
  const blockOpen = (k: string) => collapsed[k] !== false
  const toggleBlock = (k: string) => setCollapsed((c) => ({ ...c, [k]: c[k] === false ? true : false }))
  const dl = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click() }
  const genSlug = (s: string) => (s || 'airoom').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'airoom'
  const gensAll = genTab === 'liked' ? history.filter((h) => h.liked) : history
  const shownGens = gensAll.slice(0, gensShown)
  // привязка почты (MAX/VK-аккаунты)
  const [emStep, setEmStep] = useState<'idle' | 'code'>('idle')
  const [emEmail, setEmEmail] = useState('')
  const [emCode, setEmCode] = useState('')
  const [emBusy, setEmBusy] = useState(false)
  // смена/установка пароля: текущий (если есть) + новый
  const [pwOld, setPwOld] = useState('')
  const [pwNew, setPwNew] = useState('')
  const [pwBusy, setPwBusy] = useState(false)

  useEffect(() => { setName(user?.name ?? ''); setPhone(user?.phone ? fmtPhone(user.phone) : '') }, [user?.name, user?.phone])
  // списания: первые 25, «Прогрузить ещё» подгружает по 20 (сообщения чата исключены на сервере)
  useEffect(() => { getOperationsPage(25, 0).then((r) => { setOps(r.operations); setTotalOps(r.total) }).catch(() => {}) }, [])
  const loadMoreOps = async () => {
    setOpsBusy(true)
    try { const r = await getOperationsPage(20, ops.length); setOps((p) => [...p, ...r.operations]); setTotalOps(r.total) } catch { /* сеть */ }
    finally { setOpsBusy(false) }
  }
  useEffect(() => { mySupport().then((r) => setSupportReqs(r.requests)).catch(() => {}) }, [])
  useEffect(() => { setGensShown(12) }, [genTab]) // при смене вкладки — с начала

  const dataDirty = user ? (name.trim() !== (user.name || '') || (phone.trim() !== (user.phone ? fmtPhone(user.phone) : ''))) : false
  const saveData = async () => {
    if (phone.trim() && !isValidPhone(phone)) { setToast({ text: 'Телефон: укажите мобильный РФ +7 (9XX)…', icon: 'cpu' }); return }
    setSavingData(true)
    try {
      await updateProfile({ name: name.trim(), ...(phone.trim() ? { phone: phone } : {}) })
      setToast({ text: 'Данные сохранены', icon: 'check' })
    } catch (e) { setToast({ text: (e as Error).message || 'Не удалось сохранить', icon: 'cpu' }) }
    finally { setSavingData(false) }
  }

  const startAttachEmail = async () => {
    if (!isRussianEmail(emEmail)) { setToast({ text: 'Только российская почта: .ru, .su, .рф', icon: 'cpu' }); return }
    setEmBusy(true)
    try {
      const r = await attachEmailRequest(emEmail.trim().toLowerCase())
      setEmStep('code')
      if (r.devCode) setEmCode(r.devCode)
      setToast({ text: 'Код отправлен на почту', icon: 'check' })
    } catch (e) { setToast({ text: (e as Error).message, icon: 'cpu' }) }
    finally { setEmBusy(false) }
  }
  const applyAttachEmail = async () => {
    setEmBusy(true)
    try { await confirmAttachEmail(emEmail.trim().toLowerCase(), emCode); setEmStep('idle'); setEmEmail(''); setEmCode(''); setToast({ text: 'Почта привязана!', icon: 'check' }) }
    catch (e) { setToast({ text: (e as Error).message || 'Неверный код', icon: 'cpu' }) }
    finally { setEmBusy(false) }
  }

  const applyPwChange = async () => {
    if (pwNew.length < 8) { setToast({ text: 'Новый пароль — не короче 8 символов', icon: 'cpu' }); return }
    setPwBusy(true)
    try { await changePassword(pwNew, user?.hasPassword ? pwOld : undefined); setPwOld(''); setPwNew(''); setToast({ text: user?.hasPassword ? 'Пароль изменён' : 'Пароль установлен', icon: 'check' }) }
    catch (e) { setToast({ text: (e as Error).message || 'Не удалось сменить пароль', icon: 'cpu' }) }
    finally { setPwBusy(false) }
  }

  const logoutAll = async () => {
    try { await api('/auth/logout-all', { method: 'POST', body: '{}' }) } catch { /* токен и так сбросим */ }
    signOut()
  }

  if (!user) return null

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 right-[10%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.06), transparent 70%)' }} />

      <div className="relative max-w-4xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        {/* ── hero: личность + баланс + статистика ── */}
        <div className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#242424] p-5 sm:p-7 mb-5">
          <div className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full blur-[90px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.1), transparent 70%)' }} />
          <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
            {/* личность */}
            <div className="flex items-center gap-4 flex-1 min-w-0">
              <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl bg-[#F5C800] text-[#111] flex items-center justify-center font-['Unbounded'] font-black text-2xl shrink-0 shadow-[0_10px_30px_rgba(245,200,0,0.25)]">
                {(user.name || user.email || user.phone || 'A')[0].toUpperCase()}
              </div>
              <div className="min-w-0">
                <h1 className="font-['Unbounded'] font-bold text-xl sm:text-2xl truncate">{user.name || 'Профиль'}</h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-white/50 mt-1.5">
                  {user.publicId && <span className="rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-0.5 text-[11px] tabular-nums text-white/70" title="Ваш ID для поддержки">ID {user.publicId}</span>}
                  <span className="inline-flex items-center gap-1"><Calendar size={12} className="text-white/30" /> с {new Date(user.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  <span className="text-white/30">·</span>
                  <span>{regMethod(user)}</span>
                  {user.via?.vk && <span className="rounded-full bg-[#0077FF]/15 border border-[#0077FF]/30 text-[#5BA2FF] px-2 py-0.5 text-[11px]">VK ID</span>}
                  {user.via?.max && <span className="rounded-full bg-[#7B5CFF]/15 border border-[#7B5CFF]/30 text-[#A78BFA] px-2 py-0.5 text-[11px]">MAX</span>}
                </div>
              </div>
            </div>
            {/* баланс */}
            <div className="flex items-center justify-between sm:justify-end gap-4 sm:gap-5 rounded-2xl bg-[#1c1c1c]/60 border border-white/[0.06] px-4 py-3 sm:bg-transparent sm:border-0 sm:p-0">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/35">Баланс</div>
                <div className="flex items-baseline gap-1.5"><span className="font-['Unbounded'] font-black text-3xl text-[#F5C800] tabular-nums">{balance}</span><Star size={16} className="text-[#F5C800]" fill="currentColor" /></div>
              </div>
              <Link to="/app/billing" className="flex items-center gap-1.5 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-[13px] px-4 py-3 rounded-xl hover:bg-[#e0b400] transition-colors shrink-0">Пополнить</Link>
            </div>
          </div>
          {/* статистика */}
          <div className="relative grid grid-cols-3 gap-2.5 mt-5">
            <Mini label="Генераций всего" value={totalOps || stats.total} icon={BarChart3} onClick={() => setStatModal('total')} />
            <Mini label="Понравилось" value={history.filter((h) => h.liked).length || stats.liked} icon={Heart} onClick={() => setStatModal('liked')} />
            <Mini label="В галерее" value={history.length} icon={ImageIcon} onClick={() => setStatModal('gallery')} />
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4 items-start">
          {/* данные */}
          <Card icon={User} title="Данные аккаунта">
            <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-white/45">
              Способ регистрации: <span className="text-white/80 font-medium">{regMethod(user)}</span>
            </div>
            <label className="block text-[11px] text-white/45 mb-1.5">Имя</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Как к вам обращаться" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
            <label className="block text-[11px] text-white/45 mb-1.5 mt-3">Телефон (мобильный РФ)</label>
            <input value={phone} onChange={(e) => setPhone(fmtPhone(e.target.value))} placeholder="+7 (___) ___-__-__" inputMode="tel" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
            <button onClick={saveData} disabled={savingData || !dataDirty} className="mt-3 flex items-center gap-1.5 bg-[#F5C800] text-[#111] font-semibold text-sm px-4 py-2.5 rounded-lg disabled:opacity-40">
              {savingData ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Сохранить
            </button>

            {/* почта: показ или привязка с подтверждением кодом */}
            <div className="mt-4 pt-4 border-t border-white/[0.07]">
              {user.email ? (
                <Row icon={Mail} label="Почта" value={user.email} badge={user.emailVerified ? <span className="inline-flex items-center gap-1 text-[11px] text-[#22C55E]"><Check size={11} /> подтверждена</span> : <span className="text-[11px] text-[#F5C800]">не подтверждена</span>} />
              ) : emStep === 'idle' ? (
                <div>
                  <label className="block text-[11px] text-white/45 mb-1.5">Привязать почту (российский домен)</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input value={emEmail} onChange={(e) => setEmEmail(e.target.value)} type="email" placeholder="you@mail.ru" className="flex-1 bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
                    <button onClick={startAttachEmail} disabled={emBusy || !isRussianEmail(emEmail)} className="flex items-center justify-center gap-1.5 border border-[#F5C800]/30 text-[#F5C800] font-semibold text-sm px-4 py-2.5 rounded-lg hover:bg-[#F5C800]/[0.08] disabled:opacity-40">{emBusy ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} Получить код</button>
                  </div>
                  <p className="text-[11px] text-white/30 mt-1.5">Нужна для чеков об оплате и восстановления доступа</p>
                </div>
              ) : (
                <div>
                  <div className="text-[12px] text-white/55 mb-2 flex items-center gap-1.5"><MessageSquare size={13} className="text-[#F5C800]" /> Код отправлен на {emEmail}</div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input value={emCode} onChange={(e) => setEmCode(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Код из письма" inputMode="numeric" className="flex-1 bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
                    <div className="flex gap-2">
                      <button onClick={() => { setEmStep('idle'); setEmCode('') }} className="flex-1 sm:flex-none border border-white/10 text-white/60 text-sm px-4 py-2.5 rounded-lg">Отмена</button>
                      <button onClick={applyAttachEmail} disabled={emBusy || emCode.length !== 4} className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#F5C800] text-[#111] font-semibold text-sm px-4 py-2.5 rounded-lg disabled:opacity-40">{emBusy ? <Loader2 size={14} className="animate-spin" /> : 'Привязать'}</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* безопасность */}
          <Card icon={ShieldCheck} title="Безопасность">
            <div className="flex items-center gap-2 text-[13px] mb-2.5">
              <KeyRound size={14} className="text-[#F5C800]" />
              <span className="font-semibold">{user.hasPassword ? 'Смена пароля' : 'Установка пароля'}</span>
              {!user.hasPassword && <span className="text-[11px] text-white/40">— вход был через {regMethod(user)}</span>}
            </div>
            <div className="space-y-2.5">
              {user.hasPassword && (
                <input type="password" value={pwOld} onChange={(e) => setPwOld(e.target.value)} placeholder="Текущий пароль" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
              )}
              <input type="password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} placeholder="Новый пароль (от 8 символов)" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" />
              <button onClick={applyPwChange} disabled={pwBusy || pwNew.length < 8 || (!!user.hasPassword && !pwOld)} className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-sm py-2.5 disabled:opacity-40">
                {pwBusy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />} {user.hasPassword ? 'Сменить пароль' : 'Установить пароль'}
              </button>
              {user.hasPassword && user.email && <p className="text-[11px] text-white/30">Забыли текущий пароль? Выйдите и нажмите «Забыли пароль?» на форме входа — код придёт на почту.</p>}
              {!user.email && <p className="text-[11px] text-white/30">Совет: привяжите почту слева — она нужна для восстановления доступа.</p>}
              <button onClick={logoutAll} className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#EF4444]/25 py-3 text-sm text-[#EF4444]/90 hover:bg-[#EF4444]/10 transition-colors">
                <LogOut size={15} /> Выйти на всех устройствах
              </button>
            </div>
          </Card>

          {/* списания со счёта */}
          <Card icon={BarChart3} title="Списания со счёта" className="md:col-span-2">
            {ops.length === 0 ? (
              <div className="text-[13px] text-white/30 py-4 text-center">Операций пока нет — <Link to="/app" className="text-[#F5C800] hover:underline">создайте первую карточку</Link></div>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-80 overflow-y-auto pr-1.5 nice-scroll">
                  {ops.map((o) => (
                    <div key={o.id} className="flex items-center gap-3 rounded-lg bg-[#2a2a2a] border border-white/[0.05] px-3 py-2 text-[13px]">
                      <span className="w-7 h-7 rounded-md bg-[#F5C800]/10 flex items-center justify-center shrink-0">{o.kind === 'image' ? <ImageIcon size={13} className="text-[#F5C800]" /> : <FileText size={13} className="text-[#F5C800]" />}</span>
                      <div className="flex-1 min-w-0"><div className="truncate">{o.tool_name || 'Генерация'}</div><div className="text-[11px] text-white/35">{fmtDateTime(o.created_at)}</div></div>
                      <span className="text-white/45 tabular-nums shrink-0">−{o.cost} ★</span>
                    </div>
                  ))}
                </div>
                {ops.length < totalOps && (
                  <button onClick={loadMoreOps} disabled={opsBusy} className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-xl border border-white/10 py-2.5 text-[12.5px] text-white/55 hover:text-white hover:border-[#F5C800]/30 transition-colors disabled:opacity-40">
                    {opsBusy ? <Loader2 size={13} className="animate-spin" /> : <ChevronDown size={14} />} Прогрузить ещё ({totalOps - ops.length})
                  </button>
                )}
              </>
            )}
          </Card>
        </div>

        {/* ── Мои генерации: история и понравившееся ── */}
        <div className="mt-6 rounded-3xl border border-white/[0.08] bg-[#242424] p-6">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2 font-semibold text-sm"><History size={15} className="text-[#F5C800]" /> Мои генерации</div>
            <div className="flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
              {([['all', 'История', History], ['liked', 'Понравившееся', Heart]] as const).map(([id, label, Icon]) => (
                <button key={id} onClick={() => setGenTab(id)} className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors"
                  style={{ background: genTab === id ? 'rgba(245,200,0,0.12)' : 'transparent', color: genTab === id ? '#F5C800' : 'rgba(255,255,255,0.5)' }}>
                  <Icon size={13} /> {label}{id === 'liked' && history.filter((h) => h.liked).length > 0 && ` · ${history.filter((h) => h.liked).length}`}
                </button>
              ))}
            </div>
          </div>

          {shownGens.length === 0 ? (
            <div className="text-[13px] text-white/30 py-8 text-center">
              {genTab === 'liked' ? 'Пока ничего не понравилось — отмечайте лучшие результаты сердечком' : <>Генераций пока нет — <Link to="/app" className="text-[#F5C800] hover:underline">создайте первую карточку</Link></>}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {shownGens.map((g) => {
                const imgs = g.images && g.images.length > 1 ? g.images : null
                return (
                <button key={g.id} onClick={() => setOpenGen(g)} className="group relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#1c1c1c] aspect-[3/4] text-left hover:border-[#F5C800]/40 transition-colors">
                  {g.video ? (
                    <>
                      <video src={freshVideoUrl(g.video)} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="w-11 h-11 rounded-full bg-black/55 border border-white/20 flex items-center justify-center group-hover:scale-110 transition-transform"><Play size={17} className="text-[#F5C800] fill-[#F5C800] ml-0.5" /></span></span>
                    </>
                  ) : imgs ? (
                    <div className="grid w-full h-full gap-0.5" style={{ gridTemplateColumns: '1fr 1fr', gridTemplateRows: imgs.length <= 2 ? '1fr' : '1fr 1fr' }}>
                      {imgs.slice(0, 4).map((src, i) => <img key={i} src={src} alt="" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />)}
                    </div>
                  ) : g.image ? (
                    <img src={g.image} alt={g.toolName} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                  ) : g.kind === 'text' || g.text ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-3">
                      <FileText size={22} className="text-[#F5C800]/60" />
                      <p className="text-[11px] text-white/45 leading-snug line-clamp-4 text-center">{g.text}</p>
                    </div>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-3 text-center">
                      <ImageIcon size={22} className="text-white/25" />
                      <p className="text-[11px] text-white/35 leading-snug">Изображение не сохранилось</p>
                    </div>
                  )}
                  {imgs && <span className="absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold flex items-center gap-1"><ImageIcon size={10} className="text-[#F5C800]" /> {imgs.length}</span>}
                  {g.liked && <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 flex items-center justify-center"><Heart size={12} className="text-[#F5C800] fill-[#F5C800]" /></span>}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2.5 pt-6 pb-2">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium min-w-0">
                      {(() => { const TI = getTool(g.toolId).icon; return <TI size={12} className="text-[#F5C800] shrink-0" /> })()}
                      <span className="truncate">{g.toolName}</span>
                    </div>
                    <div className="text-[10px] text-white/45 mt-0.5">{fmtDateTime(g.ts)}{g.video ? ' · Видео' : g.kind === 'text' ? ' · Текст' : ''}</div>
                  </div>
                </button>
              )})}
            </div>
          )}
          {gensAll.length > gensShown && (
            <button onClick={() => setGensShown((n) => n + 10)} className="mt-3.5 w-full flex items-center justify-center gap-2 rounded-xl border border-white/10 py-2.5 text-[12.5px] text-white/55 hover:text-white hover:border-[#F5C800]/30 transition-colors">
              <ChevronDown size={14} /> Прогрузить ещё ({gensAll.length - gensShown})
            </button>
          )}
        </div>

        {/* ── обращения в поддержку: статус + ответ/отказ админа ── */}
        <div className="mt-6 rounded-3xl border border-white/[0.08] bg-[#242424] p-6">
          <div className="flex items-center gap-2 font-semibold text-sm mb-4"><MessageSquare size={15} className="text-[#F5C800]" /> Обращения в поддержку</div>
          {supportReqs.length === 0 ? (
            <div className="text-[13px] text-white/30 py-4 text-center">Обращений пока нет. Нужна помощь? Нажмите «Поддержка» в меню — мы свяжемся с вами.</div>
          ) : (
            <div className="space-y-2.5">
              {supportReqs.map((r) => {
                const st = r.status === 'answered' ? { label: 'Отвечено', c: '#22C55E', bg: 'rgba(34,197,94,0.12)' }
                  : r.status === 'declined' ? { label: 'Отклонено', c: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
                    : r.status === 'done' ? { label: 'Обработано', c: 'rgba(255,255,255,0.6)', bg: 'rgba(255,255,255,0.06)' }
                      : { label: 'На рассмотрении', c: '#F5C800', bg: 'rgba(245,200,0,0.12)' }
                return (
                  <div key={r.id} className="rounded-2xl border border-white/[0.06] bg-[#2a2a2a] p-4">
                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                      <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: st.c, background: st.bg }}>{st.label}</span>
                      <span className="text-[11px] text-white/35">{fmtDateTime(r.created_at)}</span>
                      <span className="text-[11px] text-white/30 truncate">· {r.contact}</span>
                    </div>
                    {r.message && <div className="text-[13px] text-white/70 leading-relaxed">{r.message}</div>}
                    {r.response ? (
                      <div className="mt-2.5 rounded-lg border-l-2 pl-3 py-1" style={{ borderColor: st.c }}>
                        <div className="text-[11px] text-white/40 mb-0.5">{r.status === 'declined' ? 'Ответ (отказ):' : 'Ответ поддержки:'}</div>
                        <div className="text-[13px] text-white/85 leading-relaxed whitespace-pre-line">{r.response}</div>
                      </div>
                    ) : r.status === 'new' ? (
                      <div className="text-[12px] text-white/35 mt-1.5">Заявка принята — специалист свяжется с вами по указанному контакту.</div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── модалка подробностей по статам: всего / понравилось / галерея ── */}
      <AnimatePresence>
        {statModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[2900] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setStatModal(null)} />
            <motion.div initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-lg max-h-[86vh] flex flex-col rounded-3xl border border-white/[0.08] bg-[#1f1f1f] shadow-2xl overflow-hidden">
              <div className="shrink-0 flex items-center gap-2.5 px-5 py-4 border-b border-white/[0.06]">
                {statModal === 'total' ? <BarChart3 size={16} className="text-[#F5C800]" /> : statModal === 'liked' ? <Heart size={16} className="text-[#F5C800]" /> : <ImageIcon size={16} className="text-[#F5C800]" />}
                <span className="font-['Unbounded'] font-bold text-[15px]">{statModal === 'total' ? 'Генерации — подробно' : statModal === 'liked' ? 'Понравившиеся' : 'Галерея'}</span>
                <button onClick={() => setStatModal(null)} className="ml-auto w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={17} /></button>
              </div>

              <div className="flex-1 overflow-y-auto nice-scroll p-5">
                {statModal === 'total' && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5 mb-4">
                      <div className="rounded-xl bg-[#262626] border border-white/[0.06] p-3.5 text-center"><div className="text-[10px] uppercase tracking-wider text-white/35 mb-1">Списаний всего</div><div className="font-['Unbounded'] font-bold text-2xl text-[#F5C800] tabular-nums">{totalOps}</div></div>
                      <div className="rounded-xl bg-[#262626] border border-white/[0.06] p-3.5 text-center"><div className="text-[10px] uppercase tracking-wider text-white/35 mb-1">Сохранено на устройстве</div><div className="font-['Unbounded'] font-bold text-2xl tabular-nums">{history.length}</div></div>
                    </div>
                    <div className="text-[11px] uppercase tracking-wider text-white/40 mb-2">По инструментам</div>
                    <div className="space-y-1.5">
                      {Object.entries(stats.byTool).sort((a, b) => b[1] - a[1]).map(([id, n]) => (
                        <div key={id} className="flex items-center justify-between rounded-lg bg-[#262626] border border-white/[0.05] px-3.5 py-2.5 text-[13px]">
                          <span className="text-white/75 truncate">{getTool(id).name}</span>
                          <span className="font-semibold tabular-nums shrink-0 ml-3">{n}</span>
                        </div>
                      ))}
                      {Object.keys(stats.byTool).length === 0 && <div className="text-[12.5px] text-white/30 text-center py-4">Пока нет генераций на этом устройстве.</div>}
                    </div>
                    <p className="text-[11px] text-white/30 mt-3 leading-relaxed">«Списаний всего» — оплаченные операции с сервера (без чата). Разбивка по инструментам считается по генерациям, сохранённым в этом браузере.</p>
                  </>
                )}
                {(statModal === 'liked' || statModal === 'gallery') && (() => {
                  const items = statModal === 'liked' ? history.filter((h) => h.liked) : history
                  return items.length === 0 ? (
                    <div className="text-[13px] text-white/30 text-center py-10">{statModal === 'liked' ? 'Пока ничего не понравилось — отмечайте лучшие результаты сердечком.' : 'Галерея пуста — создайте первую генерацию.'}</div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {items.map((g) => (
                        <button key={g.id} onClick={() => { setStatModal(null); setOpenGen(g) }} className="group relative rounded-xl overflow-hidden border border-white/[0.06] bg-[#141414] aspect-square text-left hover:border-[#F5C800]/40 transition-colors">
                          {g.video ? (
                            <video src={freshVideoUrl(g.video)} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                          ) : g.image ? (
                            <img src={g.image} alt={g.toolName} className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1 p-2 text-center">
                              <FileText size={16} className="text-[#F5C800]/60" />
                              <span className="text-[9px] text-white/40 leading-tight line-clamp-2">{g.toolName}</span>
                            </div>
                          )}
                          {g.liked && <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/60 flex items-center justify-center"><Heart size={10} className="text-[#F5C800] fill-[#F5C800]" /></span>}
                        </button>
                      ))}
                    </div>
                  )
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AppFooter />

      {/* ── модалка карточки генерации ── */}
      <AnimatePresence>
        {openGen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpenGen(null)}
            className="fixed inset-0 z-[3000] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
            <motion.div initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.94, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              onClick={(e) => e.stopPropagation()} className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl border border-white/[0.1] bg-[#1f1f1f]">
              <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#1f1f1f]/95 backdrop-blur border-b border-white/[0.06]">
                <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={14} className="text-[#F5C800]" /> {openGen.toolName}</div>
                <button onClick={() => setOpenGen(null)} className="text-white/40 hover:text-white"><X size={18} /></button>
              </div>

              {(openGen.photos?.length || openGen.covers?.length || openGen.seo) ? (
                /* структурированная карточка — раскрывающиеся блоки */
                <div>
                  {openGen.photos && openGen.photos.length > 0 && (
                    <GenBlock icon={ImageIcon} title="Фото товара" count={openGen.photos.length} open={blockOpen('photos')} onToggle={() => toggleBlock('photos')}>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {openGen.photos.map((src, i) => (
                          <button key={i} type="button" onClick={() => setZoomSrc(src)} className="group/i relative block rounded-lg overflow-hidden border border-white/[0.06] cursor-zoom-in aspect-square">
                            <img src={src} alt="" className="w-full h-full object-cover" />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover/i:bg-black/35 transition-colors"><Maximize2 size={16} className="opacity-0 group-hover/i:opacity-100 transition-opacity" /></span>
                          </button>
                        ))}
                      </div>
                      <button onClick={() => openGen.photos!.forEach((u, i) => dl(u, `airoom-photo-${i + 1}.png`))} className="mt-3 flex items-center gap-1.5 rounded-lg border border-white/10 px-3.5 py-2 text-[12px] text-white/70 hover:border-white/25 transition-colors"><Download size={13} /> Скачать все фото</button>
                    </GenBlock>
                  )}
                  {openGen.covers && openGen.covers.length > 0 && (
                    <GenBlock icon={LayoutTemplate} title="Обложки карточки" count={openGen.covers.length} open={blockOpen('covers')} onToggle={() => toggleBlock('covers')}>
                      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
                        {openGen.covers.map((src, i) => (
                          <button key={i} type="button" onClick={() => setZoomSrc(src)} className="shrink-0 w-28 rounded-lg overflow-hidden border border-white/[0.06] cursor-zoom-in"><img src={src} alt="" className="w-full aspect-[9/16] object-cover" /></button>
                        ))}
                      </div>
                      <button onClick={() => openGen.covers!.forEach((u, i) => dl(u, `airoom-cover-${i + 1}.png`))} className="mt-3 flex items-center gap-1.5 rounded-lg border border-white/10 px-3.5 py-2 text-[12px] text-white/70 hover:border-white/25 transition-colors"><Download size={13} /> Скачать обложки</button>
                    </GenBlock>
                  )}
                  {openGen.seo && (
                    <GenBlock icon={FileText} title="SEO-описание" open={blockOpen('seo')} onToggle={() => toggleBlock('seo')}>
                      <div className="space-y-2.5">
                        {([['SEO НАЗВАНИЕ', openGen.seo.title], ['КОРОТКОЕ ОПИСАНИЕ', openGen.seo.short], ['ПОЛНОЕ ОПИСАНИЕ', openGen.seo.full]] as const).map(([lbl, val]) => (
                          <div key={lbl} className="rounded-xl border border-white/[0.06] bg-[#242424] p-3.5">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <span className="text-[9px] font-semibold tracking-[0.1em] text-white/50">{lbl}</span>
                              <button onClick={() => { navigator.clipboard?.writeText(val || ''); setToast({ text: 'Скопировано', icon: 'copy' }) }} className="text-white/40 hover:text-[#F5C800] transition-colors"><Copy size={13} /></button>
                            </div>
                            <p className="text-[13px] text-white/85 whitespace-pre-line leading-relaxed">{val || '—'}</p>
                          </div>
                        ))}
                        <button onClick={() => { navigator.clipboard?.writeText(`НАЗВАНИЕ:\n${openGen.seo!.title}\n\nКОРОТКОЕ:\n${openGen.seo!.short}\n\nПОЛНОЕ:\n${openGen.seo!.full}`); setToast({ text: 'Весь SEO-пакет скопирован', icon: 'copy' }) }} className="flex items-center gap-1.5 rounded-lg border border-[#F5C800]/30 text-[#F5C800] px-3.5 py-2 text-[12px] hover:bg-[#F5C800]/[0.06] transition-colors"><Copy size={13} /> Скопировать весь SEO</button>
                      </div>
                    </GenBlock>
                  )}
                </div>
              ) : openGen.video ? (
                <video key={openGen.video} src={freshVideoUrl(openGen.video)} controls playsInline loop className="w-full max-h-[55vh] object-contain bg-black" />
              ) : openGen.images && openGen.images.length > 1 ? (
                <div className="grid grid-cols-2 gap-1.5 p-3 bg-[#141414] max-h-[60vh] overflow-y-auto">
                  {openGen.images.map((src, i) => (
                    <button key={i} type="button" onClick={() => setZoomSrc(src)} className="group/i relative block rounded-lg overflow-hidden border border-white/[0.06] cursor-zoom-in">
                      <img src={src} alt="" className="w-full aspect-square object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover/i:bg-black/35 transition-colors"><Maximize2 size={18} className="opacity-0 group-hover/i:opacity-100 transition-opacity" /></span>
                    </button>
                  ))}
                </div>
              ) : openGen.image ? (
                <button type="button" onClick={() => openGen.image && setZoomSrc(openGen.image)} className="block w-full cursor-zoom-in">
                  <img src={openGen.image} alt={openGen.toolName} className="w-full max-h-[55vh] object-contain bg-[#141414]" />
                </button>
              ) : openGen.kind === 'text' || openGen.text ? (
                <div className="px-5 py-5 text-sm text-white/80 leading-relaxed whitespace-pre-line max-h-[50vh] overflow-y-auto">{openGen.text}</div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2.5 py-12 bg-[#141414] text-center px-6">
                  <ImageIcon size={30} className="text-white/25" />
                  <p className="text-[13px] text-white/45">Изображение не сохранилось.<br />Создайте генерацию заново — новые сохраняются.</p>
                </div>
              )}

              <div className="p-5 border-t border-white/[0.06]">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[12px] text-white/40">{fmtDateTime(openGen.ts)} · {openGen.video ? 'Видео' : openGen.kind === 'image' ? 'Изображение' : 'Текст'}</span>
                  <button onClick={() => { toggleLike(openGen.id); setOpenGen({ ...openGen, liked: !openGen.liked }) }} className="flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-[12px] transition-colors" style={{ borderColor: openGen.liked ? '#F5C800' : 'rgba(255,255,255,0.12)', color: openGen.liked ? '#F5C800' : 'rgba(255,255,255,0.7)' }}><Heart size={13} className={openGen.liked ? 'fill-[#F5C800]' : ''} /> {openGen.liked ? 'Нравится' : 'В избранное'}</button>
                </div>
                <GenDetails g={openGen} />
                {!(openGen.photos?.length || openGen.covers?.length || openGen.seo) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                    {openGen.video ? (
                      <a href={freshVideoUrl(openGen.video)} download={`airoom-${openGen.id}.mp4`} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-[13px] py-3"><Download size={14} /> Скачать MP4</a>
                    ) : openGen.image ? (
                      <a href={openGen.image} download={`airoom-${openGen.id}.png`} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-[13px] py-3"><Download size={14} /> Скачать</a>
                    ) : (
                      <button onClick={() => { navigator.clipboard?.writeText(openGen.text || ''); setToast({ text: 'Текст скопирован', icon: 'copy' }) }} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-[13px] py-3"><Copy size={14} /> Копировать</button>
                    )}
                    {openGen.image && (
                      <button onClick={() => { navigator.clipboard?.writeText(openGen.image || ''); setToast({ text: 'Ссылка на изображение скопирована', icon: 'link-2' }) }} className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 text-white/70 text-[13px] py-3 hover:border-white/25"><Copy size={14} /> Ссылка</button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* полноэкранный просмотр фото — открывается кликом по любому фото генерации */}
      <ImageZoom src={zoomSrc} onClose={() => setZoomSrc(null)} name={`airoom-${genSlug(openGen?.toolName || 'generation')}.png`} alt={openGen?.toolName || 'Генерация'} />

      <StudioToast />
    </div>
  )
}

/* «Подробнее» в модалке генерации: настройки (формат/качество/…) + этапы с ценами */
function GenDetails({ g }: { g: GenItem }) {
  const [open, setOpen] = useState(false)
  const m = g.meta
  const LANGS: Record<string, string> = { ru: 'Русский', en: 'English', zh: '中文', fr: 'Français' }
  const facts: [string, string][] = [['Инструмент', g.toolName]]
  if (m?.format) facts.push(['Формат кадра', m.format])
  if (m?.quality) facts.push(['Качество', String(m.quality).toUpperCase()])
  if (m?.count) facts.push(['Вариантов', String(m.count)])
  if (m?.duration) facts.push(['Длительность', `${m.duration} сек`])
  if (m?.lang) facts.push(['Язык контента', LANGS[m.lang] || m.lang])
  const stages = m?.stages || []
  const total = stages.reduce((a, s) => a + s.cost, 0)
  return (
    <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#1c1c1c] overflow-hidden">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors">
        <span className="flex items-center gap-2 text-[13px] font-semibold"><Info size={14} className="text-[#F5C800]" /> Подробнее о генерации</span>
        <ChevronDown size={15} className={`text-white/45 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="px-4 pb-4 space-y-3.5">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 mb-1.5">Настройки</div>
                <div className="grid grid-cols-2 gap-2">
                  {facts.map(([k, v]) => (
                    <div key={k} className="rounded-lg border border-white/[0.06] bg-[#242424] px-3 py-2">
                      <div className="text-[10.5px] text-white/40">{k}</div>
                      <div className="text-[12.5px] font-medium text-white/85 truncate">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
              {stages.length > 0 && (
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/40 mb-1.5">Этапы генерации</div>
                  <div className="rounded-lg border border-white/[0.06] overflow-hidden">
                    {stages.map((st, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.05] last:border-0 bg-[#242424]">
                        <span className="flex items-center gap-2 text-[12.5px] text-white/75"><span className="w-4.5 h-4.5 w-[18px] h-[18px] rounded-full bg-[#F5C800]/12 border border-[#F5C800]/30 text-[#F5C800] text-[9.5px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>{st.label}</span>
                        <span className={`text-[12px] font-semibold tabular-nums ${st.cost > 0 ? 'text-[#F5C800]' : 'text-white/35'}`}>{st.cost > 0 ? `${st.cost} ★` : 'бесплатно'}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F5C800]/[0.06]">
                      <span className="flex items-center gap-1.5 text-[12.5px] font-semibold"><Coins size={13} className="text-[#F5C800]" /> Полный проход</span>
                      <span className="text-[12.5px] font-bold text-[#F5C800] tabular-nums">{total} ★</span>
                    </div>
                  </div>
                  <p className="text-[10.5px] text-white/30 mt-1.5">Цены этапов — на момент генерации. Бесплатные этапы не списывают звёзды.</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* Раскрывающийся блок модалки генерации (Фото / Обложки / SEO) */
function GenBlock({ icon: Icon, title, count, open, onToggle, children }: { icon: typeof User; title: string; count?: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="border-b border-white/[0.06] last:border-0">
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-white/[0.02] transition-colors">
        <span className="flex items-center gap-2 text-sm font-semibold"><Icon size={15} className="text-[#F5C800]" /> {title}{count != null && <span className="text-white/35 font-normal">· {count}</span>}</span>
        <ChevronDown size={16} className={`text-white/45 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden"><div className="px-5 pb-5">{children}</div></motion.div>}
      </AnimatePresence>
    </div>
  )
}
function Card({ icon: Icon, title, children, className = '' }: { icon: typeof User; title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 rounded-3xl border border-white/[0.08] bg-[#242424] p-5 sm:p-6 ${className}`}>
      <div className="flex items-center gap-2 font-semibold text-sm mb-4"><Icon size={15} className="text-[#F5C800]" /> {title}</div>
      {children}
    </div>
  )
}
function Row({ icon: Icon, label, value, badge }: { icon: typeof User; label: string; value: string; badge?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
      <Icon size={14} className="text-white/30 shrink-0" />
      <span className="text-white/45 shrink-0">{label}</span>
      <span className="text-white/85 break-all min-w-0">{value}</span>
      {badge && <span className="shrink-0">{badge}</span>}
    </div>
  )
}
function Mini({ label, value, icon: Icon, onClick }: { label: string; value: number; icon: typeof User; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center text-center gap-2 sm:flex-row sm:text-left sm:gap-3 rounded-xl bg-[#2a2a2a] border border-white/[0.05] p-3 hover:border-[#F5C800]/35 hover:bg-[#2e2e2e] transition-colors cursor-pointer">
      <span className="w-9 h-9 rounded-lg bg-[#F5C800]/12 flex items-center justify-center shrink-0">
        <Icon size={16} className="text-[#F5C800]" />
      </span>
      <div className="min-w-0">
        <div className="font-['Unbounded'] font-bold text-lg leading-none tabular-nums">{value}</div>
        <div className="text-[10.5px] text-white/45 mt-1 leading-tight">{label}</div>
      </div>
    </button>
  )
}
