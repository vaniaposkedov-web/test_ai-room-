/* ─────────────────────────────────
   Биллинг: тарифные пакеты, пополнение (ЮKassa или тестовый режим),
   списание звёзд за генерации и история. Баланс хранится на сервере.
───────────────────────────────── */
import { api, useAuth, syncBalance } from '@/lib/auth'
import { useStudio } from '@/workspace/studioStore'
import { toolStages } from '@/workspace/tools'

export interface StarPackage { id: string; name: string; stars: number; bonus: number; rub: number; hint: string; popular?: boolean }
export interface BillingInfo { rate: number; live: boolean; packages: StarPackage[]; custom: { min: number; max: number } }
export interface Payment { id: number; stars: number; rub: number; method: string; status: string; created_at: number }
export interface Operation { id: number; tool_id: string; tool_name: string; kind: string; cost: number; status: string; created_at: number }
export interface BillingHistory { balance: number; totalOperations: number; payments: Payment[]; operations: Operation[] }

export const getBillingInfo = () => api<BillingInfo>('/billing/packages')
export const getBillingHistory = () => api<BillingHistory>('/billing/history')
/** Списания постранично (без сообщений «Чата с ИИ») — для профиля. */
export const getOperationsPage = (limit = 25, offset = 0) => api<{ operations: Operation[]; total: number }>(`/billing/operations?limit=${limit}&offset=${offset}`)
/** Пополнения постранично — для страницы тарифов. */
export const getPaymentsPage = (limit = 15, offset = 0) => api<{ payments: Payment[]; total: number }>(`/billing/payments?limit=${limit}&offset=${offset}`)

/** Пополнение. dev=true — тестовое зачисление; иначе redirect на оплату ЮKassa. */
export async function topup(args: { packageId?: string; stars?: number }) {
  const r = await api<{ dev?: boolean; credited?: number; balance?: number; confirmationUrl?: string }>('/billing/topup', { method: 'POST', body: JSON.stringify(args) })
  if (r.balance !== undefined) syncBalance(r.balance)
  if (r.confirmationUrl) window.location.href = r.confirmationUrl
  return r
}

/** Параметры для оплаты по СБП через Robokassa.pay.startOp (QR прямо на сайте).
    Подпись считает сервер; зачисление — после ResultURL, как у обычного платежа. */
export interface SbpParams { merchantLogin: string; outSum: string; invId: number; receipt: string; signature: string; email: string; stars: number; rub: number }
export const topupSbp = (args: { packageId?: string; stars?: number }) =>
  api<SbpParams>('/billing/topup-sbp', { method: 'POST', body: JSON.stringify(args) })

/** Списание звёзд за генерацию. true = успех (баланс обновлён), false = недостаточно средств.
    Для неавторизованных (демо) — локальное списание. */
export async function spendStars(cost: number, meta: { toolId: string; toolName: string; kind: 'image' | 'text' }): Promise<boolean> {
  const user = useAuth.getState().user
  const studio = useStudio.getState()
  if (!user) {
    if (studio.balance < cost) return false
    studio.deductBalance(cost)
    return true
  }
  try {
    const r = await api<{ balance: number }>('/billing/spend', { method: 'POST', body: JSON.stringify({ cost, ...meta }) })
    syncBalance(r.balance)
    return true
  } catch (e) {
    const err = e as Error & { code?: string; balance?: number }
    if (err.code === 'INSUFFICIENT') { if (typeof err.balance === 'number') syncBalance(err.balance); return false }
    // сеть/сервер недоступны — не блокируем генерацию, спишем локально
    if (studio.balance < cost) return false
    studio.deductBalance(cost)
    return true
  }
}

/** Списание звёзд за конкретный этап инструмента. Бесплатный этап (cost 0) проходит без списания.
    qty — множитель (например, число генерируемых изображений). Имя операции в истории —
    «Инструмент · Этап», чтобы пользователь видел, за что именно списаны звёзды. */
export async function spendStage(toolId: string, stageId: string, meta: { toolName: string; kind: 'image' | 'text' }, qty = 1): Promise<boolean> {
  const stage = toolStages(toolId).find((s) => s.id === stageId)
  const unit = stage?.cost ?? 0
  const n = Math.max(1, Math.round(qty))
  const cost = unit * n
  if (cost <= 0) return true
  const label = `${meta.toolName} · ${stage?.label ?? stageId}${n > 1 ? ` ×${n}` : ''}`
  return spendStars(cost, { toolId, toolName: label, kind: meta.kind })
}

export const fmtRub = (n: number) => `${Math.round(n).toLocaleString('ru-RU')} ₽`
export const fmtDateTime = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
