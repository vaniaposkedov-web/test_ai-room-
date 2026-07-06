/* ─────────────────────────────────
   Авторизация по правилам РФ: регистрация — российская почта + телефон РФ +
   пароль (почта подтверждается кодом из письма); вход — почта/телефон + пароль;
   вход через VK ID и MAX (OAuth). Бэкенд и данные — на сервере в РФ (152-ФЗ).
   Токен (JWT) хранится в localStorage и передаётся в Authorization: Bearer.
───────────────────────────────── */
import { create } from 'zustand'
import { useStudio } from '@/workspace/studioStore'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'
const TOKEN_KEY = 'airoom_token'

export interface AuthUser { id: number; publicId?: string | null; phone: string | null; email: string | null; emailVerified: boolean; name: string; balance: number; status: string; createdAt: number; hasPassword?: boolean; via?: { vk: boolean; max: boolean } }
export interface Providers { password: boolean; mailLive: boolean; vk: boolean; max: boolean }

export const getToken = () => localStorage.getItem(TOKEN_KEY)
const setToken = (t: string | null) => { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY) }

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json?.message || `HTTP ${res.status}`), { code: json?.error, retryAfter: json?.retryAfter, attemptsLeft: json?.attemptsLeft, email: json?.email, balance: json?.balance })
  return json as T
}

/** Серверный баланс — источник истины для рабочей области. */
export const syncBalance = (balance: number) => { if (Number.isFinite(balance)) useStudio.setState({ balance }) }

/* Понятные сообщения об ошибках авторизации по коду ответа сервера.
   Технические тексты (SQL, HTTP, стек) никогда не показываем пользователю. */
const AUTH_ERRORS: Record<string, string> = {
  BAD_EMAIL: 'Допустима только российская почта: домены .ru, .su, .рф',
  BAD_PHONE: 'Укажите мобильный номер РФ: +7 (9XX) XXX-XX-XX',
  WEAK_PASSWORD: 'Пароль — не короче 8 символов',
  CONSENT_REQUIRED: 'Подтвердите согласие на обработку персональных данных',
  EMAIL_TAKEN: 'Эта почта уже зарегистрирована — войдите по паролю',
  PHONE_TAKEN: 'Этот номер телефона уже привязан к другому аккаунту',
  BAD_CREDENTIALS: 'Неверная почта/телефон или пароль',
  BLOCKED: 'Аккаунт заблокирован — обратитесь в поддержку',
  EMAIL_NOT_VERIFIED: 'Почта не подтверждена — отправили код повторно',
  WRONG_CODE: 'Неверный код из письма',
  CODE_EXPIRED: 'Код истёк — запросите новый',
  ATTEMPTS_EXCEEDED: 'Слишком много попыток — запросите новый код',
  COOLDOWN: 'Код уже отправлен — подождите немного',
  HOURLY_LIMIT: 'Лимит отправок исчерпан, попробуйте через час',
  TOO_MANY_REQUESTS: 'Слишком много запросов — попробуйте позже',
  SEND_FAILED: 'Не удалось отправить письмо, попробуйте позже',
  NOT_FOUND: 'Аккаунт не найден',
  SERVER_ERROR: 'Что-то пошло не так. Попробуйте ещё раз позже.',
}
const TECH = /constraint|sqlite|HTTP\s*\d|undefined|null|fetch|JSON|failed|\bat\s+\w+\.|Error:/i
/** Достаёт человекочитаемое сообщение из ошибки api(): сначала по коду, затем — безопасный текст. */
export function authErrorMessage(e: unknown, fallback = 'Что-то пошло не так. Попробуйте ещё раз.'): string {
  const err = e as { code?: string; message?: string }
  if (err?.code && AUTH_ERRORS[err.code]) return AUTH_ERRORS[err.code]
  const m = (err?.message || '').trim()
  return !m || TECH.test(m) ? fallback : m
}

const acceptAuth = (r: { token: string; user: AuthUser }) => { setToken(r.token); useAuth.setState({ user: r.user, ready: true }); syncBalance(r.user.balance); return r.user }

/** Доступные способы входа (VK/MAX включаются после настройки ключей на сервере). */
export const getProviders = () => api<Providers>('/auth/providers')

/** Регистрация: почта + телефон + пароль → код подтверждения на почту. */
export const register = (data: { name?: string; email: string; phone: string; password: string; consent: boolean }) =>
  api<{ ok: true; retryAfter: number; devCode?: string }>('/auth/register', { method: 'POST', body: JSON.stringify(data) })

/** Подтверждение почты кодом — активирует аккаунт и выдаёт токен. */
export const confirmEmail = async (email: string, code: string) =>
  acceptAuth(await api<{ token: string; user: AuthUser }>('/auth/confirm-email', { method: 'POST', body: JSON.stringify({ email, code }) }))

/** Повторная отправка кода подтверждения. */
export const resendCode = (email: string) =>
  api<{ ok: true; retryAfter: number; devCode?: string }>('/auth/resend-code', { method: 'POST', body: JSON.stringify({ email }) })

/** Вход: почта или телефон + пароль. */
export const login = async (identifier: string, password: string) =>
  acceptAuth(await api<{ token: string; user: AuthUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }))

/** Сброс пароля: запрос кода на почту. */
export const forgotPassword = (email: string) =>
  api<{ ok: true; retryAfter: number; devCode?: string }>('/auth/forgot', { method: 'POST', body: JSON.stringify({ email }) })

/** Сброс пароля: код + новый пароль (вход выполняется сразу). */
export const resetPassword = async (email: string, code: string, password: string) =>
  acceptAuth(await api<{ token: string; user: AuthUser }>('/auth/reset', { method: 'POST', body: JSON.stringify({ email, code, password }) }))

/** Обновление профиля: имя и/или телефон. Возвращает свежего пользователя. */
export async function updateProfile(data: { name?: string; phone?: string }) {
  const r = await api<{ user: AuthUser }>('/auth/profile', { method: 'PATCH', body: JSON.stringify(data) })
  useAuth.setState({ user: r.user })
  return r.user
}

/** Смена пароля (или установка, если пароля ещё нет — вход был через MAX/VK). */
export const changePassword = async (newPassword: string, oldPassword?: string) =>
  acceptAuth(await api<{ token: string; user: AuthUser }>('/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword, oldPassword }) }))

/** Привязка почты к аккаунту: код на почту → подтверждение. */
export const attachEmailRequest = (email: string) =>
  api<{ ok: true; retryAfter: number; devCode?: string }>('/auth/attach-email', { method: 'POST', body: JSON.stringify({ email }) })
export async function confirmAttachEmail(email: string, code: string) {
  const r = await api<{ user: AuthUser }>('/auth/confirm-attach', { method: 'POST', body: JSON.stringify({ email, code }) })
  useAuth.setState({ user: r.user })
  return r.user
}

/** Заявка с лендинга (контакты/тарифы). */
export const sendLead = (data: { name?: string; contact: string; message?: string; plan?: string }) =>
  api<{ ok: true }>('/leads', { method: 'POST', body: JSON.stringify(data) })

/* ── поддержка: заявка привязана к аккаунту, ответ админа виден в профиле ── */
export interface SupportRequest { id: number; contact: string; message: string; status: string; response: string | null; responded_at: number | null; created_at: number }
export const sendSupport = (d: { name?: string; network?: string; contact: string; message?: string }) =>
  api<{ ok: true }>('/support', { method: 'POST', body: JSON.stringify(d) })
export const mySupport = () => api<{ requests: SupportRequest[] }>('/support/mine')

/** Вход через VK ID — полный redirect на провайдера. */
export const socialStart = (provider: 'vk') => { window.location.href = `${API}/auth/${provider}/start` }

/** Вход через MAX (бот-флоу): получить одноразовый код и ссылку на бота. */
export const maxInit = () => api<{ code: string; link: string }>('/auth/max/init', { method: 'POST', body: '{}' })

/** Опрос подтверждения входа через MAX: 'pending' | 'expired' | пользователь (вход выполнен). */
export async function maxPoll(code: string): Promise<'pending' | 'expired' | AuthUser> {
  const r = await api<{ status: string; token?: string; user?: AuthUser }>(`/auth/max/poll?code=${encodeURIComponent(code)}`)
  if (r.status === 'ok' && r.token && r.user) return acceptAuth({ token: r.token, user: r.user })
  return r.status === 'expired' ? 'expired' : 'pending'
}

/** Форматирование номера в красивый вид +7 (9XX) XXX-XX-XX по мере ввода. */
export function fmtPhone(raw: string): string {
  let d = raw.replace(/\D/g, '')
  if (d.startsWith('8')) d = `7${d.slice(1)}`
  if (d && !d.startsWith('7')) d = `7${d}`
  d = d.slice(0, 11)
  const p = d.slice(1)
  let out = '+7'
  if (p.length) out += ` (${p.slice(0, 3)}`
  if (p.length >= 3) out += ')'
  if (p.length > 3) out += ` ${p.slice(3, 6)}`
  if (p.length > 6) out += `-${p.slice(6, 8)}`
  if (p.length > 8) out += `-${p.slice(8, 10)}`
  return out
}
export const phoneDigits = (formatted: string) => formatted.replace(/\D/g, '')
export const isValidPhone = (formatted: string) => /^79\d{9}$/.test(phoneDigits(formatted).replace(/^8/, '7'))

/* Российская почта: .ru/.su/.рф + российские почтовики на иных TLD */
const RU_TLDS = ['.ru', '.su', '.рф']
const RU_MAIL_WHITELIST = ['vk.com']
export function isRussianEmail(raw: string): boolean {
  const email = raw.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return false
  const domain = email.split('@')[1]
  return RU_TLDS.some((t) => domain.endsWith(t)) || RU_MAIL_WHITELIST.includes(domain)
}

/** Подпись пользователя для шапки: имя → телефон → почта. */
export const displayName = (u: AuthUser) => u.name || (u.phone ? fmtPhone(u.phone) : '') || u.email || 'Профиль'

interface AuthState {
  user: AuthUser | null
  ready: boolean // первичная проверка сессии завершена
  authError: string | null // ошибка OAuth-редиректа (vk_token и т.п.)
  init: () => Promise<void>
  signOut: () => void
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  ready: false,
  authError: null,
  init: async () => {
    // токен из OAuth-редиректа VK/MAX: https://site/#token=…
    const h = window.location.hash
    if (h.startsWith('#token=')) {
      setToken(decodeURIComponent(h.slice(7)))
      history.replaceState(null, '', window.location.pathname + window.location.search)
    } else if (h.startsWith('#auth_error=')) {
      set({ authError: decodeURIComponent(h.slice(12)) })
      history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    if (!getToken()) { set({ ready: true }); return }
    try { const r = await api<{ user: AuthUser }>('/auth/me'); set({ user: r.user, ready: true }); syncBalance(r.user.balance) }
    catch { setToken(null); set({ user: null, ready: true }) }
  },
  signOut: () => { setToken(null); set({ user: null }) },
}))
