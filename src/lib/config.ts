/* ─────────────────────────────────
   Общий конфиг генераций (промпты, модели, цены) — хранится на сервере и
   действует для ВСЕХ пользователей. Админка пишет его по X-Admin-Token,
   клиенты читают публично при загрузке приложения.
───────────────────────────────── */
const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'

/* Тарифный план (звёзды + бонус за рубли) — редактируется в админке «Звёзды»,
   действует и в профиле /billing, и на лендинге. */
export interface PlanCfg {
  id: string
  name: string
  stars: number
  bonus: number
  bonusOn: boolean   // показывать ли бонус
  rub: number        // цена пакета в рублях
  popular?: boolean
  hint?: string      // подпись-подробности на карточке (клиент видит под звёздами)
}

export interface ServerConfig {
  promptOverrides?: Record<string, string>
  systemOverrides?: Record<string, string>
  toolModels?: Record<string, string>
  toolCost?: Record<string, number>
  stageCost?: Record<string, number>   // цена этапа, ключ `${toolId}:${stageId}`
  stages?: Record<string, { model?: string; prompt?: string }>
  models?: { vision?: string; text?: string; image?: string }
  maxTokens?: number    // лимит токенов ответа (применяется сервером для этапов анализа/текста)
  ym?: string           // ID Яндекс.Метрики — общий для всех админов
  starRate?: number     // рублей за 1 звезду — общий
  plans?: PlanCfg[]     // тарифные пакеты (профиль + лендинг)
  chatSystem?: string                       // общий системный промпт «Чата с ИИ»
  chatMarkup?: number                       // наценка к себестоимости токенов чата (множитель)
  chatMinStars?: number                     // минимум звёзд за одно сообщение чата
  chatMaxChats?: number                     // лимит чатов на пользователя
  chatVisible?: string[]                    // id моделей чата, видимых пользователю
  antifraud?: Partial<import('@/workspace/settings').AntifraudCfg> // лимиты антифрода бесплатных AI-вызовов
  git?: Partial<import('@/workspace/settings').GitCfg> // помощник-гид «Гит»
  aiEnabled?: boolean   // на сервере задан ключ нейросети (генерация доступна)
}

let cfg: ServerConfig = {}
let loaded = false

/** Загрузить конфиг с сервера (вызывается при старте приложения). */
export async function loadServerConfig(): Promise<void> {
  try {
    const res = await fetch(`${API}/config/public`)
    if (res.ok) { cfg = (await res.json()) ?? {}; loaded = true }
  } catch { /* офлайн — работаем на дефолтах */ }
}

export const serverConfig = (): ServerConfig => cfg
export const serverConfigLoaded = () => loaded

/* ── админка: чтение/запись серверного конфига ── */
export async function fetchAdminConfig(token: string): Promise<ServerConfig> {
  const res = await fetch(`${API}/admin/config`, { headers: { 'X-Admin-Token': token } })
  if (!res.ok) throw new Error(res.status === 403 ? 'Неверный API-токен' : `HTTP ${res.status}`)
  return res.json()
}
export async function saveAdminConfig(token: string, config: ServerConfig): Promise<void> {
  const res = await fetch(`${API}/admin/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
    body: JSON.stringify(config),
  })
  if (!res.ok) throw new Error(res.status === 403 ? 'Неверный API-токен' : `HTTP ${res.status}`)
  cfg = config // сразу применяем локально
}
