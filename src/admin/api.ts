/* Клиент админ-API: реальные данные сервера (пользователи, финансы, операции).
   Все запросы — с заголовком X-Admin-Token (ADMIN_TOKEN из .env сервера). */
const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'

/* one-shot префетч-кэш: prefetchAdmin() при входе греет ключевые GET-ручки, и первый
   заход в секцию берёт готовый ответ мгновенно (запись потребляется один раз —
   дальше секции ходят в сеть как обычно, рассинхрона нет). */
const prefetchCache = new Map<string, Promise<unknown>>()

async function doReq<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token, ...(init.headers || {}) },
  })
  if (!res.ok) throw new Error(res.status === 403 ? 'Неверный API-токен' : `HTTP ${res.status}`)
  return res.json()
}
async function req<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const method = String(init.method || 'GET').toUpperCase()
  if (method !== 'GET') { prefetchCache.clear(); return doReq<T>(token, path, init) } // мутация — прогретое может устареть
  const key = `${token}:${path}`
  const hit = prefetchCache.get(key)
  if (hit) { prefetchCache.delete(key); return hit as Promise<T> }
  return doReq<T>(token, path, init)
}
/** Прогрев админки при входе: страницы открываются уже с данными. Ошибки глотаем — это только ускорение. */
export function prefetchAdmin(token: string): void {
  if (!token) return
  const warm = (path: string) => { const p = doReq(token, path); p.catch(() => prefetchCache.delete(`${token}:${path}`)); prefetchCache.set(`${token}:${path}`, p) }
  warm('/admin/users')
  warm('/admin/operations?limit=50')
  warm('/admin/finance')
  warm('/admin/errors')
  warm('/admin/antifraud')
  warm('/admin/leads')
  warm('/admin/prompt-trace?limit=300')
  warm('/admin/chat-users')
}

export interface SrvUser {
  id: number; public_id?: string | null; phone: string | null; email: string | null; vk_id?: string | null; max_id?: string | null
  name: string; balance: number; status: string; consent_at: number | null
  created_at: number; last_login_at: number | null
}
export interface SrvPayment { id: number; user_id?: number; stars: number; rub: number; method: string; status: string; created_at: number; user_name?: string; user_email?: string }
export interface SrvOperation {
  id: number; pid?: string | null; user_id: number; user_public_id?: string | null; tool_id: string; tool_name: string
  kind: string; cost: number; status: string; created_at: number
  prompt?: string | null; params?: string | null
  /* фото в списке НЕ приходят (страница весила ~48 МБ) — только флаги; сами фото тянет adminOperationMedia */
  has_src?: number; has_result?: number
  src_images?: string | null; result_image?: string | null
  user_name?: string; user_email?: string; user_phone?: string
}
/** base64-фото одной операции — грузятся по клику на миниатюру */
export const adminOperationMedia = (t: string, id: number) =>
  req<{ id: number; src_images: string | null; result_image: string | null }>(t, `/admin/operations/${id}/media`)
export interface MonthlyFinance {
  curMonth: string; prevMonth: string
  income: { cur: number; prev: number }
  spendStars: { cur: number; prev: number }
  ops: { cur: number; prev: number }
  quality: { '1k': number; '2k': number; '4k': number }
  video: number
}
export interface FinanceSummary {
  totals: { revenue: number; payments: number; stars: number; n: number; users: number }
  byTool: { tool_name: string; stars: number; n: number }[]
  byMethod: { method: string; rub: number; n: number }[]
  daily: { day: number; label: string; rub: number; ops: number; stars: number }[]
  monthly: MonthlyFinance
  byMonth: { month: string; rub: number; ops: number; stars: number }[]
  payments: SrvPayment[]
}

/* сводка по чатам пользователя (в карточке «Базы данных») */
export interface ChatStats { chats: number; messages: number; stars: number }
/* админ-просмотр переписок «Чата с ИИ» */
export interface ChatUserSummary { user_id: number; user_public_id: string | null; user_name: string | null; user_email: string | null; chats: number; messages: number; stars: number; last_at: number }
export interface AdminChatInfo { id: number; model: string; title: string; created_at: number; updated_at: number; messages: number; stars: number }
export interface AdminChatMsg { id: number; role: string; content: string; images: string | null; tokens: number | null; cost_stars: number | null; created_at: number }

export const adminUsers = (t: string) => req<{ total: number; users: SrvUser[] }>(t, '/admin/users?limit=500')
export const adminUserDetail = (t: string, id: number) =>
  req<{ user: SrvUser & { hasPassword?: boolean; via?: { vk: boolean; max: boolean } }; payments: SrvPayment[]; operations: SrvOperation[]; chatStats?: ChatStats }>(t, `/admin/users/${id}`)
export const adminChatUsers = (t: string) => req<{ users: ChatUserSummary[] }>(t, '/admin/chat-users')
export const adminUserChats = (t: string, userId: number) => req<{ chats: AdminChatInfo[] }>(t, `/admin/chat-users/${userId}`)
export const adminChatMessages = (t: string, chatId: number) => req<{ chat: { id: number; user_id: number; model: string; title: string; created_at: number }; messages: AdminChatMsg[] }>(t, `/admin/chats/${chatId}`)
export const adminTopup = (t: string, id: number, stars: number) => req<{ balance: number }>(t, `/admin/users/${id}/topup`, { method: 'POST', body: JSON.stringify({ stars }) })
export const adminSetStatus = (t: string, id: number, status: 'active' | 'blocked') => req<{ ok: true }>(t, `/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
export const adminOperations = (t: string, limit = 50) => req<{ operations: SrvOperation[]; total: number }>(t, `/admin/operations?limit=${limit}`)
export const adminFinance = (t: string) => req<FinanceSummary>(t, '/admin/finance')

export interface SrvError { id: number; scope: string; stage: string; kind: string; message: string; detail: string | null; user_id: number | null; created_at: number }
export const adminErrors = (t: string) => req<{ errors: SrvError[] }>(t, '/admin/errors')
export const adminClearErrors = (t: string) => req<{ ok: true }>(t, '/admin/errors', { method: 'DELETE' })

/* ход промтов: последние вызовы нейросети с полным текстом запроса/ответа */
export interface PromptTraceRow {
  id: number; user_id: number | null; tool_id: string; stage_id: string; kind: string; model: string
  req_system: string | null; req_user: string | null; req_images: number
  resp_text: string | null; resp_image: number
  ptok: number | null; ctok: number | null; ms: number | null; created_at: number
  user_name: string | null; user_email: string | null; user_public_id: string | null
}
export const adminPromptTrace = (t: string, tool?: string, limit = 100) =>
  req<{ rows: PromptTraceRow[] }>(t, `/admin/prompt-trace?limit=${limit}${tool ? `&tool=${encodeURIComponent(tool)}` : ''}`)

/* бэкапы: сводка размеров + скачивание файлов с токеном (fetch → blob → сохранение) */
export interface BackupInfo { dbBytes: number; mediaBytes: number; mediaFiles: number }
export const adminBackupInfo = (t: string) => req<BackupInfo>(t, '/admin/backup/info')
export async function adminDownloadBackup(t: string, kind: 'db' | 'full'): Promise<void> {
  const res = await fetch(`${API}/admin/backup/${kind}`, { headers: { 'X-Admin-Token': t } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1]
    || `airoom-${kind}-${Date.now()}.gz`
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/* антифрод бесплатных AI-вызовов: мониторинг дня + карантин */
export interface AntifraudUserRow { user_id: number; calls: number; last_at: number; user_public_id: string | null; user_name: string | null; user_email: string | null }
export interface AntifraudInfo {
  today: { calls: number; rub: number }
  top: AntifraudUserRow[]
  quarantined: { user_id: number; quarantined_until: number; user_public_id: string | null; user_name: string | null; user_email: string | null }[]
  settings: Record<string, number> | null
}
export const adminAntifraud = (t: string) => req<AntifraudInfo>(t, '/admin/antifraud')
export const adminUnquarantine = (t: string, userId: number) => req<{ ok: true }>(t, '/admin/antifraud/unquarantine', { method: 'POST', body: JSON.stringify({ userId }) })

/* себестоимость нейросети: живой баланс провайдера + реальный расход по моделям + прайс провайдера */
export interface ZvenoSummary {
  credits: { balance: number | null; totalUsage: number | null; totalCredits: number | null; currency: string } | null
  byTool: { tool_id: string; kind: string; n: number; avg_rub: number | null; sum_rub: number | null; avg_tokens: number | null }[]
  byModel: { model: string; kind: string; n: number; in_tok: number; out_tok: number; sum_rub: number; avg_rub: number | null }[]
  pricing: { id: string; in: number | null; out: number | null; ctx: number | null }[]
  totals: { n: number; sum_rub: number }
}
export const adminZveno = (t: string) => req<ZvenoSummary>(t, '/admin/zveno')

/** Вход в админку по паролю: сервер возвращает рабочий ADMIN_TOKEN — копировать вручную не нужно. */
export async function adminLogin(password: string): Promise<string> {
  const res = await fetch(`${API}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
  if (!res.ok) throw new Error(res.status === 403 ? 'Неверный пароль администратора' : `Ошибка входа (${res.status})`)
  return (await res.json()).token as string
}

export const fmtRub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
export const fmtDate = (ts: number) => new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })
export const fmtDateTime = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
/** Полная дата-время в ISO-виде: 2026-06-29 16:18:03 */
export const fmtDateTimeFull = (ts: number) => new Date(ts).toLocaleString('sv-SE')
/** Подпись пользователя: имя → почта → телефон */
export const userLabel = (u: { name?: string | null; email?: string | null; phone?: string | null }) => u.name || u.email || (u.phone ? `+${u.phone}` : '—')
