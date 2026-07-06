import { useEffect, useState } from 'react'
import { Crown, Plus, Trash2, Save, Loader2, RefreshCw, Users, Star, CalendarPlus, Ban, Search } from 'lucide-react'
import { Card, SectionTitle, Stat, Pill, Field, input, TokenBar } from '../ui'
import { adminUsers, userLabel, type SrvUser } from '../api'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'
const fmtD = (ts: number) => new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
const fmtN = (n: number) => Number(n || 0).toLocaleString('ru-RU')

interface PlanRow { id?: number; name: string; priceRub: number; starsLimit: number; discount: number; features: string[]; active: boolean; sort: number }
interface SubRow {
  id: number; userId: number; userPublicId: string | null; userName: string | null; userEmail: string | null
  planName: string; priceRub: number; status: string; spent: number; limit: number; startsAt: number; endsAt: number; createdAt: number
}

/* Управление подпиской «Для организаций»: планы-шаблоны, индивидуальная выдача, подписчики.
   embedded — рендер внутри вкладки «Звёзды» (без собственного заголовка и токен-бара). */
export default function SubscriptionsSection({ token, setToken, embedded = false }: { token: string; setToken: (t: string) => void; embedded?: boolean }) {
  const [plans, setPlans] = useState<PlanRow[]>([])
  const [subs, setSubs] = useState<SubRow[]>([])
  const [users, setUsers] = useState<SrvUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  // выдача: поиск пользователя + режим (готовый план / индивидуальные условия)
  const [grantUser, setGrantUser] = useState('')
  const [showSuggest, setShowSuggest] = useState(false)
  const [grantMode, setGrantMode] = useState<'plan' | 'custom'>('custom')
  const [grantPlan, setGrantPlan] = useState<number | ''>('')
  const [grantDays, setGrantDays] = useState(30)
  const [cName, setCName] = useState('Индивидуальный')
  const [cPrice, setCPrice] = useState(9900)
  const [cLimit, setCLimit] = useState(18000)
  const [cDiscount, setCDiscount] = useState(45)

  const req = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`${API}${path}`, { ...init, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token, ...(init.headers || {}) } })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((j as { message?: string })?.message || (res.status === 403 ? 'Неверный API-токен' : `HTTP ${res.status}`))
    return j as T
  }

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try {
      const [p, s, u] = await Promise.all([
        req<{ plans: PlanRow[] }>('/admin/org-plans'),
        req<{ subscriptions: SubRow[] }>('/admin/subscriptions'),
        adminUsers(token),
      ])
      setPlans(p.plans); setSubs(s.subscriptions); setUsers(u.users)
      if (p.plans.length && grantPlan === '') setGrantPlan(p.plans[0].id!)
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const updPlan = (i: number, patch: Partial<PlanRow>) => setPlans((ps) => ps.map((p, k) => k === i ? { ...p, ...patch } : p))
  const addPlan = () => setPlans((ps) => [...ps, { name: 'Новый план', priceRub: 4900, starsLimit: 8000, discount: 30, features: [], active: true, sort: ps.length + 1 }])
  const savePlan = async (p: PlanRow, i: number) => {
    setBusy(`plan${i}`)
    try { const r = await req<{ plans: PlanRow[] }>('/admin/org-plans', { method: 'POST', body: JSON.stringify(p) }); setPlans(r.plans); setMsg('План сохранён') }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  const delPlan = async (p: PlanRow, i: number) => {
    if (!p.id) { setPlans((ps) => ps.filter((_, k) => k !== i)); return }
    setBusy(`del${i}`)
    try { await req(`/admin/org-plans/${p.id}`, { method: 'DELETE' }); setPlans((ps) => ps.filter((_, k) => k !== i)) }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const grant = async () => {
    if (!grantUser.trim()) return
    setBusy('grant'); setMsg('')
    try {
      const body: Record<string, unknown> = { user: grantUser.trim(), days: grantDays }
      if (grantMode === 'custom') body.custom = { name: cName, priceRub: cPrice, starsLimit: cLimit, discount: cDiscount }
      else body.planId = grantPlan
      await req('/admin/subscriptions', { method: 'POST', body: JSON.stringify(body) })
      setMsg('Подписка активирована'); setGrantUser(''); load()
    } catch (e) { setMsg(`Ошибка: ${(e as Error).message}`) } finally { setBusy(null) }
  }
  const extend = async (s: SubRow, days: number) => {
    setBusy(`ext${s.id}`)
    try { await req(`/admin/subscriptions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ extendDays: days }) }); load() }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }
  const setStatus = async (s: SubRow, status: string) => {
    setBusy(`st${s.id}`)
    try { await req(`/admin/subscriptions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); load() }
    catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const suggestions = grantUser.trim().length >= 2
    ? users.filter((u) => `${u.name} ${u.email ?? ''} ${u.phone ?? ''} ${u.public_id ?? ''}`.toLowerCase().includes(grantUser.trim().toLowerCase())).slice(0, 6)
    : []
  const activeSubs = subs.filter((s) => (s.status === 'active' || s.status === 'cancelled') && s.endsAt > Date.now())
  const mrr = activeSubs.reduce((sum, s) => sum + s.priceRub, 0)
  const statusPill = (st: string) => st === 'active' ? <Pill tone="green">активна</Pill> : st === 'cancelled' ? <Pill tone="yellow">до конца периода</Pill> : <Pill tone="neutral">истекла</Pill>

  return (
    <div>
      {!embedded && <>
        <SectionTitle title="Подписки" desc="Подписка «Для организаций»: индивидуальные условия для каждого пользователя. Планы-шаблоны, выдача, подписчики." />
        <TokenBar token={token} setToken={setToken} onLoad={load} loading={loading} error={error} />
      </>}
      {embedded && error && <div className="mb-3 text-[12.5px] text-[#EF4444]">{error}</div>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat icon={Crown} label="Активных подписок" value={activeSubs.length} accent />
        <Stat icon={Users} label="Всего оформлений" value={subs.length} />
        <Stat icon={Star} label="★ израсходовано (актив.)" value={fmtN(activeSubs.reduce((s, x) => s + x.spent, 0))} />
        <Stat label="MRR (актив.)" value={`${fmtN(mrr)} ₽`} />
      </div>

      {/* ── индивидуальная выдача: найти пользователя → настроить условия ── */}
      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-1"><Crown size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Выдать подписку пользователю</span></div>
        <p className="text-[12px] text-white/40 mb-4">Подписки оформляются индивидуально (заявка приходит в Telegram/«Заявки»). Найдите пользователя по ID из сообщения и настройте его условия.</p>

        <div className="relative mb-3">
          <div className="flex items-center gap-2 rounded-lg bg-[#2e2e2e] border border-white/10 px-3 py-2.5 focus-within:border-[#F5C800]/50">
            <Search size={15} className="text-white/35 shrink-0" />
            <input value={grantUser} onChange={(e) => { setGrantUser(e.target.value); setShowSuggest(true) }} onFocus={() => setShowSuggest(true)}
              placeholder="User ID (10 цифр), почта или имя…" className="flex-1 bg-transparent text-sm outline-none placeholder:text-white/25" />
          </div>
          {showSuggest && suggestions.length > 0 && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setShowSuggest(false)} />
              <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-xl border border-white/10 bg-[#2a2a2a] shadow-2xl overflow-hidden">
                {suggestions.map((u) => (
                  <button key={u.id} onClick={() => { setGrantUser(u.public_id || String(u.id)); setShowSuggest(false) }} className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.05] transition-colors">
                    <span className="w-8 h-8 rounded-full bg-[#F5C800]/12 text-[#F5C800] flex items-center justify-center text-[13px] font-bold shrink-0">{userLabel(u)[0]?.toUpperCase()}</span>
                    <span className="flex-1 min-w-0"><span className="block text-[13px] truncate">{userLabel(u)}</span><span className="block text-[11px] text-white/40 truncate">{u.email ?? '—'}</span></span>
                    <span className="text-[11.5px] text-[#38bdf8] tabular-nums shrink-0">{u.public_id ?? u.id}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex gap-2 mb-3.5">
          {([['custom', 'Индивидуальные условия'], ['plan', 'По готовому плану']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setGrantMode(id)} className="px-3.5 py-2 rounded-lg border text-[12.5px] font-semibold transition-colors" style={{ borderColor: grantMode === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: grantMode === id ? '#F5C800' : 'rgba(255,255,255,0.55)', background: grantMode === id ? 'rgba(245,200,0,0.06)' : 'transparent' }}>{label}</button>
          ))}
        </div>

        {grantMode === 'custom' ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <Field label="Название плана"><input value={cName} onChange={(e) => setCName(e.target.value)} className={input} /></Field>
            <Field label="Цена ₽/мес"><input type="number" min={0} value={cPrice} onChange={(e) => setCPrice(Math.max(0, Math.round(+e.target.value || 0)))} className={input} /></Field>
            <Field label="Лимит расходов ★"><input type="number" min={1} value={cLimit} onChange={(e) => setCLimit(Math.max(1, Math.round(+e.target.value || 1)))} className={input} /></Field>
            <Field label="Скидка %"><input type="number" min={0} max={99} value={cDiscount} onChange={(e) => setCDiscount(Math.min(99, Math.max(0, Math.round(+e.target.value || 0))))} className={input} /></Field>
            <Field label="Период, дней"><input type="number" min={1} max={366} value={grantDays} onChange={(e) => setGrantDays(Math.min(366, Math.max(1, Math.round(+e.target.value || 30))))} className={input} /></Field>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="План">
              <select value={grantPlan} onChange={(e) => setGrantPlan(Number(e.target.value))} className={input}>
                {plans.filter((p) => p.id).map((p) => <option key={p.id} value={p.id}>{p.name} · {fmtN(p.priceRub)} ₽ · {fmtN(p.starsLimit)} ★</option>)}
              </select>
            </Field>
            <Field label="Период, дней"><input type="number" min={1} max={366} value={grantDays} onChange={(e) => setGrantDays(Math.min(366, Math.max(1, Math.round(+e.target.value || 30))))} className={input} /></Field>
          </div>
        )}

        <div className="flex items-center gap-3 mt-3.5">
          <button onClick={grant} disabled={busy === 'grant' || !grantUser.trim()} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
            {busy === 'grant' ? <Loader2 size={14} className="animate-spin" /> : <Crown size={14} />} Активировать подписку
          </button>
          {grantMode === 'custom' && <span className="text-[11.5px] text-white/35 tabular-nums">≈ {cLimit > 0 ? (cPrice / cLimit).toFixed(2) : '—'} ₽/★</span>}
          {msg && <span className="text-[12.5px] text-white/55">{msg}</span>}
        </div>
      </Card>

      {/* ── подписчики ── */}
      <Card className="!p-0 overflow-hidden mb-5">
        <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
          <span className="font-semibold text-sm">Подписчики</span>
          <button onClick={load} disabled={loading} className="flex items-center gap-1.5 text-[12.5px] text-white/55 hover:text-white disabled:opacity-40">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Обновить</button>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {subs.map((sb) => {
            const pct = Math.min(100, Math.round((sb.spent / Math.max(1, sb.limit)) * 100))
            return (
              <div key={sb.id} className="px-5 py-3.5">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium truncate">{sb.userName || sb.userEmail || `#${sb.userId}`}</span>
                      {sb.userPublicId && <span className="text-[11.5px] text-[#38bdf8] tabular-nums">ID {sb.userPublicId}</span>}
                      <Pill tone="yellow">{sb.planName}</Pill>
                      {statusPill(sb.status)}
                    </div>
                    <div className="text-[11.5px] text-white/40 mt-1">{fmtD(sb.startsAt)} – {fmtD(sb.endsAt)} · {fmtN(sb.priceRub)} ₽/мес</div>
                  </div>
                  <div className="w-44 shrink-0">
                    <div className="flex justify-between text-[11px] text-white/45 mb-1 tabular-nums"><span>{fmtN(sb.spent)} ★</span><span>{fmtN(sb.limit)} ★ ({pct}%)</span></div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct > 90 ? '#EF4444' : '#F5C800' }} /></div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => extend(sb, 30)} disabled={busy === `ext${sb.id}`} title="+30 дней" className="flex items-center gap-1 rounded-lg border border-white/10 text-white/60 px-2.5 py-1.5 text-[11.5px] hover:border-[#F5C800]/40 hover:text-[#F5C800] transition-colors disabled:opacity-40"><CalendarPlus size={13} /> +30д</button>
                    {(sb.status === 'active' || sb.status === 'cancelled') && sb.endsAt > Date.now() && (
                      <button onClick={() => setStatus(sb, 'expired')} disabled={busy === `st${sb.id}`} title="Прекратить сейчас" className="flex items-center gap-1 rounded-lg border border-[#EF4444]/25 text-[#EF4444]/90 px-2.5 py-1.5 text-[11.5px] hover:bg-[#EF4444]/10 transition-colors disabled:opacity-40"><Ban size={13} /> Стоп</button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
          {subs.length === 0 && <div className="px-5 py-8 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка…' : 'Подписок пока нет') : 'Вставьте API-токен и загрузите'}</div>}
        </div>
      </Card>

      {/* ── планы-витрина (страница подписки + лендинг) ── */}
      <Card>
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2"><Crown size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Планы-витрина</span></div>
          <button onClick={addPlan} className="flex items-center gap-1.5 rounded-lg border border-[#F5C800]/30 text-[#F5C800] px-3 py-1.5 text-[12.5px] font-semibold hover:bg-[#F5C800]/[0.06] transition-colors"><Plus size={14} /> Добавить</button>
        </div>
        <p className="text-[12px] text-white/40 mb-4">Показываются на странице «Подписка» и лендинге как ориентир. Реальные условия каждому пользователю задаются выше индивидуально.</p>
        <div className="space-y-3">
          {plans.map((p, i) => (
            <div key={p.id ?? `new${i}`} className="rounded-xl border border-white/[0.06] bg-[#262626] p-3.5">
              <div className="grid grid-cols-2 sm:grid-cols-[1.2fr_0.8fr_0.8fr_0.6fr_0.5fr_0.5fr] gap-2.5">
                <Field label="Название"><input value={p.name} onChange={(e) => updPlan(i, { name: e.target.value })} className={input} /></Field>
                <Field label="Цена ₽/мес"><input type="number" min={0} value={p.priceRub} onChange={(e) => updPlan(i, { priceRub: Math.max(0, Math.round(+e.target.value || 0)) })} className={input} /></Field>
                <Field label="Лимит ★/мес"><input type="number" min={0} value={p.starsLimit} onChange={(e) => updPlan(i, { starsLimit: Math.max(0, Math.round(+e.target.value || 0)) })} className={input} /></Field>
                <Field label="Скидка %"><input type="number" min={0} max={99} value={p.discount} onChange={(e) => updPlan(i, { discount: Math.min(99, Math.max(0, Math.round(+e.target.value || 0))) })} className={input} /></Field>
                <Field label="Порядок"><input type="number" value={p.sort} onChange={(e) => updPlan(i, { sort: Math.round(+e.target.value || 0) })} className={input} /></Field>
                <Field label="Показ">
                  <button onClick={() => updPlan(i, { active: !p.active })} className="w-full rounded-lg border px-2 py-2.5 text-[12.5px] font-semibold transition-colors" style={{ borderColor: p.active ? 'rgba(34,197,94,0.35)' : 'rgba(255,255,255,0.1)', color: p.active ? '#22C55E' : 'rgba(255,255,255,0.45)' }}>{p.active ? 'Виден' : 'Скрыт'}</button>
                </Field>
              </div>
              <Field label="Пункты (по одному в строке)">
                <textarea value={p.features.join('\n')} onChange={(e) => updPlan(i, { features: e.target.value.split('\n') })} rows={2} className={`${input} resize-y`} />
              </Field>
              <div className="flex items-center gap-2 mt-2.5">
                <button onClick={() => savePlan({ ...p, features: p.features.map((f) => f.trim()).filter(Boolean) }, i)} disabled={busy === `plan${i}`} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-3.5 py-2 text-[12.5px] disabled:opacity-40">{busy === `plan${i}` ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Сохранить</button>
                <button onClick={() => delPlan(p, i)} disabled={busy === `del${i}`} className="flex items-center gap-1.5 rounded-lg border border-[#EF4444]/30 text-[#EF4444] px-3 py-2 text-[12.5px] hover:bg-[#EF4444]/10 transition-colors disabled:opacity-40"><Trash2 size={13} /> Удалить</button>
                <span className="ml-auto text-[11.5px] text-white/35 tabular-nums">≈ {p.starsLimit > 0 ? (p.priceRub / p.starsLimit).toFixed(2) : '—'} ₽/★</span>
              </div>
            </div>
          ))}
          {plans.length === 0 && <div className="text-[12px] text-white/30 py-3 text-center">{token ? 'Планов нет — добавьте первый.' : 'Вставьте API-токен и загрузите.'}</div>}
        </div>
      </Card>
    </div>
  )
}
