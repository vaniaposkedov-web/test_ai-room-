import { useEffect, useState } from 'react'
import { Star, Coins, Plus, ArrowRightLeft, Loader2, Wallet, Gift, CloudUpload, Check } from 'lucide-react'
import { Card, SectionTitle, Stat, SearchBox, Field, input, TokenBar } from '../ui'
import { adminUsers, adminTopup, fmtRub, userLabel, type SrvUser } from '../api'
import { DEFAULT_PLANS, type AISettings } from '@/workspace/settings'
import { fetchAdminConfig, saveAdminConfig, type PlanCfg } from '@/lib/config'
// ОТКЛЮЧЕНО: подписки «Для организаций» (вернуть импорт + тумблер при включении)
// import { Crown } from 'lucide-react'
// import SubscriptionsSection from './SubscriptionsSection'

export default function StarsSection({ token, setToken, settings, setSettings }: {
  token: string; setToken: (t: string) => void; settings: AISettings; setSettings: (s: AISettings) => void
}) {
  // ОТКЛЮЧЕНО: режим «подписки организаций» — вкладка всегда в режиме пополнений
  const mode = 'topup' as 'topup' | 'subs'
  const [users, setUsers] = useState<SrvUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [amounts, setAmounts] = useState<Record<number, number>>({})
  const [busyId, setBusyId] = useState<number | null>(null)

  const rate = settings.starRate
  const plans: PlanCfg[] = settings.plans?.length ? settings.plans : DEFAULT_PLANS
  const setPlan = (i: number, patch: Partial<PlanCfg>) => setSettings({ ...settings, plans: plans.map((p, idx) => (idx === i ? { ...p, ...patch } : p)) })
  const setPopular = (i: number, on: boolean) => setSettings({ ...settings, plans: plans.map((p, idx) => ({ ...p, popular: idx === i ? on : (on ? false : p.popular) })) })

  /* публикация курса и тарифов на сервер — иначе клиенты изменений не увидят
     (правки без публикации живут только в localStorage этого браузера) */
  const [pubBusy, setPubBusy] = useState(false)
  const [pubMsg, setPubMsg] = useState('')
  const publish = async () => {
    if (!token) { setPubMsg('Ошибка: нет API-токена — войдите в админку заново'); return }
    setPubBusy(true); setPubMsg('')
    try {
      // мёржим ТОЛЬКО курс и тарифы поверх текущего серверного конфига —
      // промты и другие настройки не затрагиваются
      const srv = await fetchAdminConfig(token)
      await saveAdminConfig(token, { ...srv, starRate: settings.starRate, plans })
      setPubMsg('Опубликовано: курс и тарифы действуют для всех пользователей')
    } catch (e) { setPubMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setPubBusy(false) }
  }
  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setUsers((await adminUsers(token)).users) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const topup = async (id: number) => {
    const amt = amounts[id] ?? 100
    if (amt <= 0) return
    setBusyId(id)
    try { const r = await adminTopup(token, id, amt); setUsers((us) => us.map((u) => (u.id === id ? { ...u, balance: r.balance } : u))) } catch (e) { setError((e as Error).message) } finally { setBusyId(null) }
  }

  const filtered = users.filter((u) => `${u.name} ${u.email ?? ''} ${u.phone ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const totalStars = users.reduce((s, u) => s + u.balance, 0)

  return (
    <div>
      <SectionTitle title="Звёзды" desc="Курс обмена рублей на звёзды, балансы пользователей и ручное начисление." />
      <TokenBar token={token} setToken={setToken} onLoad={load} loading={loading} error={error} />

      {/* ОТКЛЮЧЕНО: тумблер «Пополнения ↔ Подписки организаций» (вернуть при включении фичи)
      <div className="flex gap-2 mb-5">
        {([['topup', 'Пополнения звёзд', Wallet], ['subs', 'Подписки организаций', Crown]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setMode(id)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors" style={{ borderColor: mode === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: mode === id ? '#F5C800' : 'rgba(255,255,255,0.6)', background: mode === id ? 'rgba(245,200,0,0.06)' : 'transparent' }}><Icon size={15} /> {label}</button>
        ))}
      </div>
      */}

      {mode === 'subs' ? null /* ОТКЛЮЧЕНО: <SubscriptionsSection token={token} setToken={setToken} embedded /> */ : (
      <>
      <div className="grid lg:grid-cols-3 gap-4 mb-5">
        <Card className="lg:col-span-1">
          <div className="flex items-center gap-2 mb-3"><ArrowRightLeft size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Курс обмена</span></div>
          <Field label="Рублей за 1 звезду">
            <div className="flex items-center gap-2">
              <input type="number" min={0.1} step={0.1} value={rate} onChange={(e) => setSettings({ ...settings, starRate: Math.max(0.1, +e.target.value || 0.1) })} className={`${input} w-28`} />
              <span className="text-white/45 text-sm">₽ / ★</span>
            </div>
          </Field>
          <div className="mt-4 rounded-xl bg-[#262626] border border-white/[0.06] p-4 text-center">
            <div className="font-['Unbounded'] font-bold text-2xl text-[#F5C800]">1 ★ = {rate} ₽</div>
            <div className="text-[12px] text-white/40 mt-2">100 ★ = {fmtRub(100 * rate)} · 1000 ₽ = {Math.round(1000 / rate)} ★</div>
          </div>
          <p className="text-[11px] text-white/30 mt-3">Изменения курса применяются к клиентам после кнопки «Опубликовать» ниже.</p>
        </Card>

        <div className="lg:col-span-2 grid grid-cols-2 gap-4 content-start">
          <Stat icon={Star} label="Звёзд на балансах" value={totalStars.toLocaleString('ru-RU')} accent />
          <Stat icon={Coins} label="Эквивалент" value={fmtRub(totalStars * rate)} />
          <Stat label="Пользователей" value={users.length} />
          <Stat label="Средний баланс" value={`${Math.round(totalStars / Math.max(users.length, 1))} ★`} />
        </div>
      </div>

      {/* редактор тарифных планов — карточки оплаты на лендинге и в профиле */}
      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-1"><Wallet size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Тарифные планы оплаты</span></div>
        <p className="text-[12px] text-white/40 mb-4">Карточки «Старт / Студия / Бизнес» — на лендинге и в профиле (/billing). Чтобы клиенты увидели изменения, нажмите «Опубликовать» под карточками.</p>
        <div className="grid md:grid-cols-3 gap-3">
          {plans.map((p, i) => (
            <div key={p.id} className="rounded-2xl border p-4" style={{ borderColor: p.popular ? '#F5C800' : 'rgba(255,255,255,0.08)', background: p.popular ? 'rgba(245,200,0,0.05)' : '#262626' }}>
              <Field label="Название карточки"><input value={p.name} onChange={(e) => setPlan(i, { name: e.target.value })} className={input} /></Field>
              <div className="mt-2"><Field label="Подробности (подпись на карточке)"><input value={p.hint ?? ''} onChange={(e) => setPlan(i, { hint: e.target.value.slice(0, 60) })} placeholder="Например: Для регулярных карточек" className={input} /></Field></div>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <Field label="Звёзды"><input type="number" min={0} value={p.stars} onChange={(e) => setPlan(i, { stars: Math.max(0, Math.round(+e.target.value || 0)) })} className={input} /></Field>
                <Field label="Цена, ₽"><input type="number" min={0} value={p.rub} onChange={(e) => setPlan(i, { rub: Math.max(0, Math.round(+e.target.value || 0)) })} className={input} /></Field>
              </div>
              <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#2e2e2e] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] text-white/75 flex items-center gap-1.5"><Gift size={13} className="text-[#22C55E]" /> Бонусные звёзды</span>
                  <button type="button" onClick={() => setPlan(i, { bonusOn: !p.bonusOn })} aria-label="Бонус вкл/выкл" className="relative w-10 h-6 rounded-full transition-colors shrink-0" style={{ background: p.bonusOn ? '#F5C800' : 'rgba(255,255,255,0.15)' }}>
                    <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: p.bonusOn ? 'translateX(16px)' : 'none' }} />
                  </button>
                </div>
                {p.bonusOn && <input type="number" min={0} value={p.bonus} onChange={(e) => setPlan(i, { bonus: Math.max(0, Math.round(+e.target.value || 0)) })} className={`${input} mt-2.5`} placeholder="Сколько бонусных звёзд" />}
              </div>
              <label className="flex items-center gap-2 mt-3 cursor-pointer text-[12px] text-white/60 select-none">
                <input type="checkbox" checked={!!p.popular} onChange={(e) => setPopular(i, e.target.checked)} className="w-4 h-4 accent-[#F5C800]" /> Популярный (выделить)
              </label>
              <div className="mt-3 pt-3 border-t border-white/[0.06] text-[11px] text-white/40">Превью: <span className="text-[#F5C800] font-semibold">{p.stars}★{p.bonusOn && p.bonus > 0 ? ` +${p.bonus}` : ''}</span> за {p.rub.toLocaleString('ru-RU')} ₽</div>
            </div>
          ))}
        </div>
        <div className="mt-4 pt-4 border-t border-white/[0.06] flex items-center gap-3 flex-wrap">
          <button onClick={publish} disabled={pubBusy || !token}
            className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
            {pubBusy ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />} Опубликовать курс и тарифы
          </button>
          <span className="text-[11.5px] text-white/35">Публикует курс обмена и карточки — сразу видно всем пользователям</span>
          {pubMsg && <span className={`flex items-center gap-1.5 text-[12.5px] ${pubMsg.startsWith('Ошибка') ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{!pubMsg.startsWith('Ошибка') && <Check size={13} />}{pubMsg}</span>}
        </div>
      </Card>

      <Card className="!p-0 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.06] gap-3 flex-wrap">
          <span className="font-semibold text-sm">Балансы пользователей</span>
          <SearchBox value={q} onChange={setQ} placeholder="Имя, email, телефон…" />
        </div>
        <div className="divide-y divide-white/[0.05]">
          {filtered.map((u) => {
            const amt = amounts[u.id] ?? 100
            return (
              <div key={u.id} className="flex items-center gap-3 px-5 py-3 flex-wrap sm:flex-nowrap">
                <div className="flex-1 min-w-0"><div className="text-sm font-medium truncate">{userLabel(u)}</div><div className="text-[12px] text-white/40 truncate">{u.email ?? (u.phone ? `+${u.phone}` : '—')}</div></div>
                <div className="flex items-center gap-1 text-sm font-semibold text-[#F5C800] tabular-nums w-20 justify-end">{u.balance} <Star size={12} fill="currentColor" /></div>
                <div className="flex items-center gap-2">
                  <input type="number" value={amt} onChange={(e) => setAmounts((m) => ({ ...m, [u.id]: Math.round(+e.target.value) }))} className="w-20 bg-[#2e2e2e] border border-white/10 rounded-lg px-2.5 py-2 text-sm outline-none focus:border-[#F5C800]/50" />
                  <button onClick={() => topup(u.id)} disabled={busyId === u.id} className="flex items-center gap-1.5 bg-[#F5C800] text-[#111] font-semibold text-[13px] px-3 py-2 rounded-lg whitespace-nowrap disabled:opacity-50">{busyId === u.id ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Начислить</button>
                </div>
              </div>
            )
          })}
          {filtered.length === 0 && <div className="px-5 py-8 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка…' : 'Не найдено') : 'Вставьте API-токен и нажмите «Загрузить»'}</div>}
        </div>
      </Card>
      </>
      )}
    </div>
  )
}
