/* Подписка «Для организаций»: планы (публично), моя подписка, оформление/отмена. */
import { api } from '@/lib/auth'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'

export interface OrgPlan { id: number; name: string; priceRub: number; starsLimit: number; discount: number; features: string[] }
export interface MySub {
  id: number; planId: number; planName: string; priceRub: number; discount: number
  status: 'active' | 'cancelled' | 'expired'; spent: number; limit: number; left: number
  startsAt: number; endsAt: number
}

/** Публичные планы (без авторизации — для лендинга). */
export async function fetchOrgPlans(): Promise<OrgPlan[]> {
  const res = await fetch(`${API}/subscription/plans`)
  if (!res.ok) return []
  return ((await res.json())?.plans ?? []) as OrgPlan[]
}

export const mySubscription = () => api<{ sub: MySub | null }>('/subscription/mine')
export const subscribeToPlan = (planId: number) => api<{ dev?: boolean; sub?: MySub; confirmationUrl?: string }>('/subscription/subscribe', { method: 'POST', body: JSON.stringify({ planId }) })
export const cancelSubscription = () => api<{ sub: MySub | null }>('/subscription/cancel', { method: 'POST' })

/** Подтянуть остаток лимита подписки в studioStore (для пре-чеков визардов). */
export async function syncSubLeft(setSubLeft: (n: number) => void): Promise<void> {
  try { const r = await mySubscription(); setSubLeft(r.sub && r.sub.status !== 'expired' ? r.sub.left : 0) } catch { /* не критично */ }
}
