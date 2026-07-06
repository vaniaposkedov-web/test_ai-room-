import { createContext, useContext, useEffect, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, User, Phone, Mail, MessageSquare, CheckCircle, ArrowRight, ArrowLeft, Smartphone, ShieldCheck, Loader2, Lock, Eye, EyeOff, KeyRound } from 'lucide-react'
import {
  register, confirmEmail, resendCode, login, forgotPassword, resetPassword,
  fmtPhone, isValidPhone, phoneDigits, isRussianEmail, sendLead,
  getProviders, socialStart, maxInit, maxPoll, useAuth, authErrorMessage, type Providers,
} from '@/lib/auth'

/* ─────────────────────────────────
   Modal context
───────────────────────────────── */
type ModalType = 'login' | 'register' | 'lead' | null

interface ModalApi {
  openLogin: () => void
  openRegister: () => void
  openLead: (plan?: string) => void
  close: () => void
}

const Ctx = createContext<ModalApi>({ openLogin: () => {}, openRegister: () => {}, openLead: () => {}, close: () => {} })
export const useModal = () => useContext(Ctx)

/* ─────────────────────────────────
   Shell
───────────────────────────────── */
function ModalShell({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <motion.div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.97 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-white/[0.08] bg-[#1A1A1A] p-7 shadow-2xl"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"
          aria-label="Закрыть"
        >
          <X size={17} />
        </button>
        {children}
      </motion.div>
    </motion.div>
  )
}

/* ─────────────────────────────────
   Shared input (с глазком для пароля)
───────────────────────────────── */
function Input({
  icon: Icon, label, type = 'text', value, onChange, placeholder, inputMode, autoFocus, onEnter,
}: {
  icon: typeof User
  label: string
  type?: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  inputMode?: 'tel' | 'numeric' | 'text'
  autoFocus?: boolean
  onEnter?: () => void
}) {
  const [focused, setFocused] = useState(false)
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  return (
    <div
      className="flex items-center gap-3 rounded-xl px-4 py-3 transition-colors"
      style={{
        border: `1px solid ${focused ? 'rgba(255,225,53,0.4)' : 'rgba(255,255,255,0.08)'}`,
        background: 'rgba(255,255,255,0.02)',
      }}
    >
      <Icon size={15} style={{ color: focused ? '#FFE135' : 'rgba(255,255,255,0.3)' }} />
      <div className="flex-1 min-w-0">
        <div className="text-[10px] font-semibold uppercase tracking-widest text-white/30 mb-0.5">{label}</div>
        <input
          type={isPassword && show ? 'text' : type}
          value={value}
          inputMode={inputMode}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
          className="w-full bg-transparent text-[14px] text-white/85 outline-none placeholder:text-white/20"
        />
      </div>
      {isPassword && (
        <button type="button" onClick={() => setShow((v) => !v)} className="text-white/30 hover:text-white/70 transition-colors" aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}>
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      )}
    </div>
  )
}

function SuccessView({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  return (
    <div className="py-6 flex flex-col items-center text-center">
      <motion.div
        initial={{ scale: 0, rotate: -30 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', stiffness: 200, damping: 14 }}
        className="w-16 h-16 rounded-full bg-brand-yellow flex items-center justify-center mb-5"
      >
        <CheckCircle size={30} className="text-brand-dark" strokeWidth={2.5} />
      </motion.div>
      <h3 className="font-display font-black text-2xl text-white mb-2">{title}</h3>
      <p className="text-white/45 text-sm max-w-[280px] leading-relaxed">{text}</p>
      <button
        onClick={onClose}
        className="mt-6 font-display font-bold text-sm px-6 py-3 rounded-xl bg-brand-yellow text-brand-dark"
      >
        Готово
      </button>
    </div>
  )
}

function FormHead({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="text-center mb-5">
      <div className="font-display font-black text-lg tracking-tight mb-3 text-white">
        AI<span className="text-brand-yellow">ROOM</span>
      </div>
      <h3 className="font-display font-black text-2xl text-white">{title}</h3>
      <p className="text-white/40 text-sm mt-1">{subtitle}</p>
    </div>
  )
}

function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null
  return <div className="mt-3 text-[12.5px] text-[#EF4444] leading-relaxed">{children}</div>
}

function SubmitBtn({ onClick, disabled, loading, children }: { onClick: () => void; disabled?: boolean; loading?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      className="mt-5 w-full py-3.5 rounded-xl bg-brand-yellow text-brand-dark font-display font-bold flex items-center justify-center gap-2 disabled:opacity-35 disabled:cursor-not-allowed"
    >
      {loading ? <Loader2 size={17} className="animate-spin" /> : children}
    </button>
  )
}

function ConsentCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { close } = useModal() // переход на документ закрывает модалку; черновик формы сохранён
  return (
    <label className="flex items-start gap-2.5 mt-4 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#FFE135]" />
      <span className="text-[11.5px] text-white/40 leading-relaxed">
        Я даю{' '}
        <Link to="/privacy" onClick={close} className="text-brand-yellow/90 hover:underline">согласие на обработку персональных данных</Link>{' '}
        (152-ФЗ) и принимаю{' '}
        <Link to="/terms" onClick={close} className="text-brand-yellow/90 hover:underline">условия использования</Link>
      </span>
    </label>
  )
}

/* Черновик регистрации: переживает переход на /privacy и /terms (sessionStorage). */
const DRAFT_KEY = 'airoom_reg_draft'
interface RegDraft { name: string; email: string; phone: string; password: string; consent: boolean }
function loadDraft(): RegDraft {
  try { return { name: '', email: '', phone: '', password: '', consent: false, ...JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}') } }
  catch { return { name: '', email: '', phone: '', password: '', consent: false } }
}
const saveDraft = (d: RegDraft) => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)) } catch { /* noop */ } }
const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* noop */ } }

/* ─────────────────────────────────
   Вход через российские сервисы: VK ID и MAX
───────────────────────────────── */
function VkIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <rect width="24" height="24" rx="5.5" fill="#0077FF" />
      <path fill="#fff" d="M12.785 17.242c-4.673 0-7.34-3.204-7.45-8.534h2.341c.077 3.913 1.802 5.57 3.169 5.911V8.708h2.204v3.375c1.35-.146 2.768-1.683 3.246-3.375h2.205c-.367 2.084-1.905 3.621-2.999 4.253 1.094.512 2.846 1.853 3.512 4.28h-2.427c-.521-1.622-1.819-2.878-3.537-3.049v3.05h-.264Z" />
    </svg>
  )
}
function MaxIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id="maxg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2E7BFF" />
          <stop offset="100%" stopColor="#7B5CFF" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="5.5" fill="url(#maxg)" />
      <path fill="#fff" d="M6 17V7.4c0-.3.36-.45.57-.23L12 12.6l5.43-5.43c.21-.22.57-.07.57.23V17h-2.2v-5.2l-3.1 3.1a.98.98 0 0 1-1.4 0l-3.1-3.1V17H6Z" />
    </svg>
  )
}
function SocialRow({ providers, onMax }: { providers: Providers | null; onMax: () => void }) {
  const items = [
    { id: 'vk' as const, label: 'VK ID', icon: <VkIcon />, on: !!providers?.vk, run: () => socialStart('vk') },
    { id: 'max' as const, label: 'MAX', icon: <MaxIcon />, on: !!providers?.max, run: onMax },
  ]
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {items.map((s) => (
        <button
          key={s.id}
          onClick={() => s.on && s.run()}
          disabled={!s.on}
          title={s.on ? `Войти через ${s.label}` : `${s.label} — скоро`}
          className="relative flex items-center justify-center gap-2 py-3 rounded-xl border border-white/[0.08] bg-white/[0.02] transition-colors enabled:hover:border-[#FFE135]/40 enabled:hover:bg-white/[0.04] disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {s.icon}
          <span className="text-[13px] font-semibold text-white/80">{s.label}</span>
          {!s.on && <span className="absolute -top-1.5 right-2 rounded-full bg-[#2e2e2e] border border-white/10 px-1.5 py-px text-[9px] text-white/45">скоро</span>}
        </button>
      ))}
    </div>
  )
}

/* ── Вход через MAX: код → бот → подтверждение ── */
function useMaxLogin(onSuccess: () => void) {
  const [session, setSession] = useState<{ code: string; link: string } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!session) return
    const iv = setInterval(async () => {
      try {
        const r = await maxPoll(session.code)
        if (r === 'expired') { setError('Код истёк — попробуйте ещё раз'); setSession(null) }
        else if (r !== 'pending') { setSession(null); onSuccess() }
      } catch { /* сеть мигнула — продолжаем опрос */ }
    }, 2500)
    return () => clearInterval(iv)
  }, [session]) // eslint-disable-line
  const start = async () => {
    setError('')
    try { const s = await maxInit(); setSession(s); window.open(s.link, '_blank', 'noopener') }
    catch (e) { setError(authErrorMessage(e, 'Вход через MAX недоступен')) }
  }
  return { session, start, cancel: () => setSession(null), error, setError }
}

function MaxWaitView({ code, link, onCancel }: { code: string; link: string; onCancel: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-col items-center text-center py-2">
      <div className="mb-4"><MaxIcon /></div>
      <h4 className="font-display font-bold text-lg text-white mb-1.5">Вход через MAX</h4>
      <p className="text-[13px] text-white/45 leading-relaxed max-w-[300px]">Откройте чат с ботом <span className="text-white/75 font-medium">AiRoom</span> и отправьте ему этот код:</p>
      <button
        onClick={() => { navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
        title="Скопировать код"
        className="mt-4 font-display font-black text-[34px] tracking-[10px] text-brand-yellow bg-brand-yellow/[0.07] border border-brand-yellow/25 rounded-2xl px-6 py-3 hover:bg-brand-yellow/[0.12] transition-colors"
      >
        {code}
      </button>
      <div className="h-5 mt-1.5 text-[11px] text-white/35">{copied ? 'Скопировано!' : 'Нажмите, чтобы скопировать'}</div>
      <a href={link} target="_blank" rel="noopener noreferrer" className="mt-2 w-full py-3.5 rounded-xl bg-brand-yellow text-brand-dark font-display font-bold flex items-center justify-center gap-2">
        Открыть MAX <ArrowRight size={17} />
      </a>
      <div className="flex items-center gap-2 mt-4 text-[12.5px] text-white/45"><Loader2 size={14} className="animate-spin text-brand-yellow" /> Ждём подтверждение от бота…</div>
      <button onClick={onCancel} className="mt-3 text-[12px] text-white/35 hover:text-white transition-colors">Отмена</button>
    </div>
  )
}
function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 my-5">
      <div className="flex-1 h-px bg-white/10" />
      <span className="text-[11px] text-white/30 whitespace-nowrap">{label}</span>
      <div className="flex-1 h-px bg-white/10" />
    </div>
  )
}

function useProviders(): Providers | null {
  const [providers, setProviders] = useState<Providers | null>(null)
  useEffect(() => { getProviders().then(setProviders).catch(() => setProviders({ password: true, mailLive: false, vk: false, max: false })) }, [])
  return providers
}
function useCountdown(): [number, (s: number) => void] {
  const [timer, setTimer] = useState(0)
  useEffect(() => {
    if (timer <= 0) return
    const t = setInterval(() => setTimer((s) => s - 1), 1000)
    return () => clearInterval(t)
  }, [timer > 0]) // eslint-disable-line
  return [timer, setTimer]
}

/* ─────────────────────────────────
   ВХОД: почта или телефон + пароль (+ «забыли пароль»)
───────────────────────────────── */
function LoginForm({ onClose, onSwitch }: { onClose: () => void; onSwitch: () => void }) {
  const providers = useProviders()
  const navigate = useNavigate()
  const oauthError = useAuth((s) => s.authError)
  const [view, setView] = useState<'login' | 'forgot' | 'reset' | 'confirm'>('login')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('') // для forgot/reset/confirm
  const [code, setCode] = useState('')
  const [newPass, setNewPass] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [devHint, setDevHint] = useState(false)
  const [timer, setTimer] = useCountdown()
  // успешный вход → сразу в рабочую платформу
  const finish = () => { clearDraft(); onClose(); navigate('/app') }
  const max = useMaxLogin(finish)

  const idValue = identifier.trim()
  const idValid = isRussianEmail(idValue) || isValidPhone(idValue)

  const doLogin = async () => {
    setError('')
    if (!idValid || password.length < 1) { setError('Укажите почту/телефон и пароль'); return }
    setLoading(true)
    try {
      await login(isValidPhone(idValue) ? phoneDigits(idValue) : idValue.toLowerCase(), password)
      finish()
    } catch (e) {
      const err = e as Error & { code?: string; email?: string; retryAfter?: number }
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        // почта не подтверждена — отправляем код и ведём на подтверждение
        const em = err.email || (isRussianEmail(idValue) ? idValue.toLowerCase() : '')
        setEmail(em)
        try {
          const r = await resendCode(em)
          setTimer(r.retryAfter || 45)
          if (r.devCode) { setCode(r.devCode); setDevHint(true) }
        } catch { /* кулдаун — не страшно */ }
        setView('confirm')
        setError('')
      } else setError(authErrorMessage(err, 'Не удалось войти'))
    } finally { setLoading(false) }
  }

  const doForgot = async () => {
    setError('')
    if (!isRussianEmail(email)) { setError('Укажите российскую почту: .ru, .su, .рф'); return }
    setLoading(true)
    try {
      const r = await forgotPassword(email.trim().toLowerCase())
      setTimer(r.retryAfter || 45)
      if (r.devCode) { setCode(r.devCode); setDevHint(true) }
      setView('reset')
    } catch (e) { setError(authErrorMessage(e, 'Не удалось отправить код')) }
    finally { setLoading(false) }
  }

  const doReset = async () => {
    setError('')
    if (code.length !== 4) { setError('Введите 4 цифры из письма'); return }
    if (newPass.length < 8) { setError('Новый пароль — не короче 8 символов'); return }
    setLoading(true)
    try { await resetPassword(email.trim().toLowerCase(), code, newPass); finish() }
    catch (e) { setError(authErrorMessage(e, 'Не удалось сбросить пароль')) }
    finally { setLoading(false) }
  }

  const doConfirm = async () => {
    setError('')
    if (code.length !== 4) { setError('Введите 4 цифры из письма'); return }
    setLoading(true)
    try { await confirmEmail(email, code); finish() }
    catch (e) { setError(authErrorMessage(e, 'Неверный код')) }
    finally { setLoading(false) }
  }

  if (max.session) return <div><FormHead title="Вход" subtitle="Подтвердите вход в мессенджере MAX" /><MaxWaitView code={max.session.code} link={max.session.link} onCancel={max.cancel} /></div>

  return (
    <div>
      <FormHead title="Вход" subtitle="Почта или телефон + пароль, VK ID или MAX" />
      <SocialRow providers={providers} onMax={max.start} />
      <Divider label="или по паролю" />

      {view === 'login' && (
        <div>
          <div className="space-y-3">
            <Input icon={Mail} label="Почта или телефон" value={identifier} onChange={(v) => setIdentifier(/^[\d+78(]/.test(v.trim()) ? fmtPhone(v) : v)} placeholder="you@mail.ru или +7 (9XX) …" autoFocus />
            <Input icon={Lock} label="Пароль" type="password" value={password} onChange={setPassword} placeholder="••••••••" onEnter={doLogin} />
          </div>
          <div className="flex justify-end mt-2">
            <button onClick={() => { setView('forgot'); setError(''); setEmail(isRussianEmail(idValue) ? idValue : '') }} className="text-[12px] text-white/40 hover:text-brand-yellow transition-colors">Забыли пароль?</button>
          </div>
          <ErrorText>{error || max.error || (oauthError ? 'Не удалось войти через соцсеть, попробуйте ещё раз' : '')}</ErrorText>
          <SubmitBtn onClick={doLogin} disabled={!idValid || !password} loading={loading}>Войти <ArrowRight size={17} /></SubmitBtn>
          <p className="text-center text-[12px] text-white/35 mt-4">
            Нет аккаунта?{' '}
            <button onClick={onSwitch} className="text-brand-yellow font-semibold hover:underline">Регистрация</button>
          </p>
        </div>
      )}

      {view === 'forgot' && (
        <div>
          <div className="flex items-center gap-2 text-[13px] text-white/55 mb-4">
            <KeyRound size={15} className="text-brand-yellow" /> Восстановление пароля
            <button onClick={() => { setView('login'); setError('') }} className="ml-auto flex items-center gap-1 text-white/40 hover:text-white text-[12px]"><ArrowLeft size={13} /> Назад</button>
          </div>
          <Input icon={Mail} label="Почта аккаунта" type="email" value={email} onChange={setEmail} placeholder="you@mail.ru" autoFocus onEnter={doForgot} />
          <ErrorText>{error}</ErrorText>
          <SubmitBtn onClick={doForgot} disabled={!isRussianEmail(email)} loading={loading}>Получить код <ArrowRight size={17} /></SubmitBtn>
        </div>
      )}

      {(view === 'reset' || view === 'confirm') && (
        <div>
          <div className="flex items-center gap-2 text-[13px] text-white/55 mb-4">
            <ShieldCheck size={15} className="text-brand-yellow shrink-0" />
            <span className="truncate">Код отправлен на <span className="text-white/85 font-medium">{email}</span></span>
            <button onClick={() => { setView('login'); setError(''); setCode('') }} className="ml-auto flex items-center gap-1 text-white/40 hover:text-white text-[12px] shrink-0"><ArrowLeft size={13} /> Назад</button>
          </div>
          <div className="space-y-3">
            <Input icon={MessageSquare} label="Код из письма" inputMode="numeric" value={code} onChange={(v) => { setCode(v.replace(/\D/g, '').slice(0, 4)); setDevHint(false) }} placeholder="••••" autoFocus />
            {view === 'reset' && <Input icon={Lock} label="Новый пароль (от 8 символов)" type="password" value={newPass} onChange={setNewPass} placeholder="••••••••" onEnter={doReset} />}
          </div>
          {devHint && <div className="mt-2 text-[11.5px] text-brand-yellow/80">Тестовый режим: почтовый сервер ещё не подключён, код подставлен автоматически.</div>}
          <ErrorText>{error}</ErrorText>
          <SubmitBtn onClick={view === 'reset' ? doReset : doConfirm} disabled={code.length !== 4 || (view === 'reset' && newPass.length < 8)} loading={loading}>
            {view === 'reset' ? 'Сменить пароль и войти' : 'Подтвердить почту'} <ArrowRight size={17} />
          </SubmitBtn>
          <p className="text-center text-[12px] text-white/35 mt-4">
            {timer > 0 ? <>Отправить код повторно через {timer} с</> : (
              <button onClick={view === 'reset' ? doForgot : async () => { try { const r = await resendCode(email); setTimer(r.retryAfter || 45); if (r.devCode) { setCode(r.devCode); setDevHint(true) } } catch (e) { setError(authErrorMessage(e)) } }} className="text-brand-yellow font-semibold hover:underline">Отправить код ещё раз</button>
            )}
          </p>
        </div>
      )}
    </div>
  )
}

/* ─────────────────────────────────
   РЕГИСТРАЦИЯ: почта + телефон + пароль → код из письма
───────────────────────────────── */
function RegisterForm({ onClose, onSwitch }: { onClose: () => void; onSwitch: () => void }) {
  const providers = useProviders()
  const navigate = useNavigate()
  const draft = loadDraft() // восстановление после перехода на /privacy или /terms
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [name, setName] = useState(draft.name)
  const [email, setEmail] = useState(draft.email)
  const [phone, setPhone] = useState(draft.phone)
  const [password, setPassword] = useState(draft.password)
  const [consent, setConsent] = useState(draft.consent)
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [devHint, setDevHint] = useState(false)
  const [timer, setTimer] = useCountdown()
  // успешная регистрация → сразу в рабочую платформу
  const finish = () => { clearDraft(); onClose(); navigate('/app') }
  const max = useMaxLogin(finish)

  // автосохранение черновика, чтобы данные не терялись при просмотре документов
  useEffect(() => { saveDraft({ name, email, phone, password, consent }) }, [name, email, phone, password, consent])

  const formValid = isRussianEmail(email) && isValidPhone(phone) && password.length >= 8 && consent

  const doRegister = async () => {
    setError('')
    if (!isRussianEmail(email)) { setError('Допустима только российская почта: домены .ru, .su, .рф (mail.ru, yandex.ru, vk.com)'); return }
    if (!isValidPhone(phone)) { setError('Укажите мобильный номер РФ: +7 (9XX) XXX-XX-XX'); return }
    if (password.length < 8) { setError('Пароль — не короче 8 символов'); return }
    if (!consent) { setError('Подтвердите согласие на обработку персональных данных'); return }
    setLoading(true)
    try {
      const r = await register({ name: name.trim() || undefined, email: email.trim().toLowerCase(), phone: phoneDigits(phone), password, consent })
      setTimer(r.retryAfter || 45)
      setStep('code')
      setCode('')
      if (r.devCode) { setCode(r.devCode); setDevHint(true) }
    } catch (e) {
      const err = e as Error & { retryAfter?: number }
      if (err.retryAfter) setTimer(err.retryAfter)
      setError(authErrorMessage(err, 'Не удалось зарегистрироваться'))
    } finally { setLoading(false) }
  }

  const doConfirm = async () => {
    setError('')
    if (code.length !== 4) { setError('Введите 4 цифры из письма'); return }
    setLoading(true)
    try { await confirmEmail(email.trim().toLowerCase(), code); finish() }
    catch (e) { setError(authErrorMessage(e, 'Неверный код')) }
    finally { setLoading(false) }
  }

  const doResend = async () => {
    setError('')
    try {
      const r = await resendCode(email.trim().toLowerCase())
      setTimer(r.retryAfter || 45)
      if (r.devCode) { setCode(r.devCode); setDevHint(true) }
    } catch (e) { setError(authErrorMessage(e, 'Не удалось отправить код')) }
  }

  if (max.session) return <div><FormHead title="Регистрация" subtitle="Подтвердите вход в мессенджере MAX" /><MaxWaitView code={max.session.code} link={max.session.link} onCancel={max.cancel} /></div>

  return (
    <div>
      <FormHead title="Регистрация" subtitle="Российская почта + телефон + пароль" />
      <SocialRow providers={providers} onMax={max.start} />
      <Divider label="или по почте" />

      {step === 'form' && (
        <div>
          <div className="space-y-3">
            <Input icon={User} label="Имя (необязательно)" value={name} onChange={setName} placeholder="Как к вам обращаться" />
            <Input icon={Mail} label="Российская почта" type="email" value={email} onChange={setEmail} placeholder="you@mail.ru · @yandex.ru · @vk.com" autoFocus />
            <Input icon={Smartphone} label="Номер телефона" type="tel" inputMode="tel" value={phone} onChange={(v) => setPhone(fmtPhone(v))} placeholder="+7 (___) ___-__-__" />
            <Input icon={Lock} label="Пароль (от 8 символов)" type="password" value={password} onChange={setPassword} placeholder="••••••••" onEnter={doRegister} />
          </div>
          <p className="mt-2 text-[11px] text-white/30">Почта — только российские домены: .ru, .su, .рф. На неё придёт код подтверждения.</p>
          <ConsentCheck checked={consent} onChange={setConsent} />
          <ErrorText>{error || max.error}</ErrorText>
          <SubmitBtn onClick={doRegister} disabled={!formValid} loading={loading}>Создать аккаунт <ArrowRight size={17} /></SubmitBtn>
          <p className="text-center text-[12px] text-white/35 mt-4">
            Уже есть аккаунт?{' '}
            <button onClick={onSwitch} className="text-brand-yellow font-semibold hover:underline">Войти</button>
          </p>
        </div>
      )}

      {step === 'code' && (
        <div>
          <div className="flex items-center gap-2 text-[13px] text-white/55 mb-4">
            <ShieldCheck size={15} className="text-brand-yellow shrink-0" />
            <span className="truncate">Код отправлен на <span className="text-white/85 font-medium">{email.trim()}</span></span>
            <button onClick={() => { setStep('form'); setError('') }} className="ml-auto flex items-center gap-1 text-white/40 hover:text-white text-[12px] shrink-0"><ArrowLeft size={13} /> Изменить</button>
          </div>
          <Input icon={MessageSquare} label="Код из письма" inputMode="numeric" value={code} onChange={(v) => { const d = v.replace(/\D/g, '').slice(0, 4); setCode(d); setDevHint(false) }} placeholder="••••" autoFocus onEnter={doConfirm} />
          {devHint && <div className="mt-2 text-[11.5px] text-brand-yellow/80">Тестовый режим: почтовый сервер ещё не подключён, код подставлен автоматически.</div>}
          <ErrorText>{error}</ErrorText>
          <SubmitBtn onClick={doConfirm} disabled={code.length !== 4} loading={loading}>Подтвердить почту <ArrowRight size={17} /></SubmitBtn>
          <p className="text-center text-[12px] text-white/35 mt-4">
            {timer > 0 ? <>Отправить код повторно через {timer} с</> : (
              <button onClick={doResend} className="text-brand-yellow font-semibold hover:underline">Отправить код ещё раз</button>
            )}
          </p>
        </div>
      )}
    </div>
  )
}

/* ─────────────────────────────────
   Lead form
───────────────────────────────── */
function LeadForm({ plan, onClose }: { plan?: string; onClose: () => void }) {
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async () => {
    setError('')
    if (contact.trim().length < 3) { setError('Укажите телефон, e-mail или Telegram'); return }
    setLoading(true)
    try {
      // заявка сохраняется на сервере и видна в админке («Заявки»)
      await sendLead({ name, contact, message: msg, plan })
      setDone(true)
    } catch (e) { setError(authErrorMessage(e, 'Не удалось отправить заявку')) }
    finally { setLoading(false) }
  }

  if (done) return <SuccessView title="Заявка принята!" text="Мы свяжемся с вами в ближайшее время и поможем начать." onClose={onClose} />

  return (
    <div>
      <h3 className="font-display font-black text-2xl text-white mb-1">
        {plan ? `Тариф «${plan}»` : 'Начать проект'}
      </h3>
      <p className="text-white/40 text-sm mb-6">
        {plan ? 'Оставьте контакт — подключим тариф и поможем со стартом.' : 'Оставьте контакт — обсудим задачу и подберём решение.'}
      </p>
      <div className="space-y-3">
        <Input icon={User} label="Имя" value={name} onChange={setName} />
        <Input icon={Phone} label="Telegram или телефон" value={contact} onChange={setContact} />
        <Input icon={MessageSquare} label="Комментарий" value={msg} onChange={setMsg} />
      </div>
      <ErrorText>{error}</ErrorText>
      <button
        onClick={submit}
        disabled={loading}
        className="mt-5 w-full py-3.5 rounded-xl bg-brand-yellow text-brand-dark font-display font-bold flex items-center justify-center gap-2 disabled:opacity-40"
      >
        {loading ? <Loader2 size={17} className="animate-spin" /> : <>Отправить заявку <ArrowRight size={17} /></>}
      </button>
      <p className="text-center text-[11px] text-white/30 mt-4">
        Нажимая кнопку, вы соглашаетесь с <Link to="/privacy" target="_blank" className="hover:text-white/60 underline">политикой конфиденциальности</Link>
      </p>
    </div>
  )
}

/* ─────────────────────────────────
   Provider
───────────────────────────────── */
export function ModalProvider({ children }: { children: React.ReactNode }) {
  const [type, setType] = useState<ModalType>(null)
  const [plan, setPlan] = useState<string | undefined>(undefined)

  // открытие формы по ?auth=login | ?auth=register — реагируем на КАЖДУЮ навигацию,
  // в т.ч. на редирект RequireAuth для гостей (раньше срабатывало только при первой загрузке)
  const location = useLocation()
  useEffect(() => {
    const sp = new URLSearchParams(location.search)
    const a = sp.get('auth')
    if ((a === 'login' || a === 'register') && !useAuth.getState().user) {
      setType(a)
      sp.delete('auth')
      window.history.replaceState(null, '', location.pathname + (sp.toString() ? `?${sp}` : '') + location.hash)
    }
  }, [location.search, location.pathname])

  const openLogin = () => { setPlan(undefined); setType('login') }
  const openRegister = () => { setPlan(undefined); setType('register') }
  const openLead = (p?: string) => { setPlan(p); setType('lead') }
  const close = () => setType(null)

  return (
    <Ctx.Provider value={{ openLogin, openRegister, openLead, close }}>
      {children}
      <AnimatePresence>
        {type && (
          <ModalShell onClose={close}>
            {type === 'login' && <LoginForm onClose={close} onSwitch={() => setType('register')} />}
            {type === 'register' && <RegisterForm onClose={close} onSwitch={() => setType('login')} />}
            {type === 'lead' && <LeadForm plan={plan} onClose={close} />}
          </ModalShell>
        )}
      </AnimatePresence>
    </Ctx.Provider>
  )
}
