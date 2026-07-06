import { useEffect, useState } from 'react'
import { Users, Eye, BarChart3, Search, X, ShieldCheck, Loader2 } from 'lucide-react'
import { Card, SectionTitle, Stat, SearchBox, Field, input, Pill, TokenBar } from '../ui'
import { Area, Donut } from '../Charts'
import { adminUsers, adminUserDetail, fmtDate, userLabel, type SrvUser } from '../api'
import type { AISettings } from '@/workspace/settings'

const COLORS = ['#F5C800', '#60A5FA', '#A78BFA', '#22C55E']
const authMethod = (u: SrvUser) => (u.vk_id ? 'VK ID' : u.max_id ? 'MAX' : 'Почта')

/* регистрации по дням за N дней */
function regSeries(users: SrvUser[], days: number) {
  const now = Date.now(), DAY = 86_400_000
  const buckets: { label: string; total: number; day: number }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * DAY); d.setHours(0, 0, 0, 0)
    buckets.push({ day: +d, label: new Date(now - i * DAY).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }), total: 0 })
  }
  for (const u of users) { const d = new Date(u.created_at); d.setHours(0, 0, 0, 0); const b = buckets.find((x) => x.day === +d); if (b) b.total += 1 }
  return buckets
}

export default function MetrikaSection({ token, setToken, settings, setSettings, focusUserId, onClearFocus }: {
  token: string; setToken: (t: string) => void; settings: AISettings; setSettings: (s: AISettings) => void; focusUserId: number | null; onClearFocus: () => void
}) {
  const [users, setUsers] = useState<SrvUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<number | null>(focusUserId)
  const [det, setDet] = useState<{ operations: unknown[]; payments: unknown[] } | null>(null)

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setUsers((await adminUsers(token)).users) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line
  useEffect(() => { if (focusUserId) { setSelId(focusUserId); window.scrollTo({ top: 0 }) } }, [focusUserId])
  useEffect(() => {
    if (!selId || !token) { setDet(null); return }
    adminUserDetail(token, selId).then((d) => setDet({ operations: d.operations, payments: d.payments })).catch(() => setDet(null))
  }, [selId, token])

  const sel = selId ? users.find((u) => u.id === selId) ?? null : null
  const byMethod = Object.entries(users.reduce<Record<string, number>>((m, u) => ((m[authMethod(u)] = (m[authMethod(u)] || 0) + 1), m), {}))
  const matches = q ? users.filter((u) => `${u.name} ${u.email ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : []

  return (
    <div>
      <SectionTitle title="Метрика" desc="Подключение Яндекс.Метрики и реальная аналитика регистраций по данным сервера." />
      <TokenBar token={token} setToken={setToken} onLoad={load} loading={loading} error={error} />

      {/* подключение ЯМ */}
      <Card className="mb-5">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1"><Field label="Номер счётчика Яндекс.Метрики" hint="После «Сохранить» счётчик подключится на всём сайте (clickmap, webvisor, trackLinks).">
            <input value={settings.ym} onChange={(e) => setSettings({ ...settings, ym: e.target.value.replace(/\D/g, '') })} placeholder="например 98765432" className={input} />
          </Field></div>
          <Pill tone={settings.ym ? 'green' : 'neutral'}>{settings.ym ? 'счётчик подключён' : 'не подключён'}</Pill>
        </div>
        <p className="text-[11px] text-white/30 mt-3">Полная веб-аналитика (визиты, источники, устройства) доступна в кабинете Яндекс.Метрики. Ниже — данные регистраций из БД сервиса.</p>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat icon={Users} label="Пользователей" value={users.length} accent />
        <Stat icon={Eye} label="За 7 дней" value={regSeries(users, 7).reduce((s, d) => s + d.total, 0)} sub="новых регистраций" />
        <Stat icon={ShieldCheck} label="С подтв. почтой" value={users.filter((u) => u.email).length} />
        <Stat label="Через VK/MAX" value={users.filter((u) => u.vk_id || u.max_id).length} />
      </div>

      <Card className="mb-4">
        <div className="flex items-center justify-between mb-2"><div className="font-semibold text-sm">Регистрации за 30 дней</div><span className="text-[12px] text-white/40">по дням</span></div>
        <Area data={regSeries(users, 30)} height={140} label="Регистраций" />
      </Card>

      <Card className="mb-5"><div className="font-semibold text-sm mb-4">Способ регистрации</div>{byMethod.length ? <Donut data={byMethod.map(([label, value], i) => ({ label, value, color: COLORS[i % COLORS.length] }))} /> : <div className="text-[12px] text-white/30">Нет данных.</div>}</Card>

      {/* поиск пользователя */}
      <Card>
        <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
          <div className="font-semibold text-sm flex items-center gap-2"><Search size={15} className="text-[#F5C800]" /> Анализ по пользователю</div>
          <SearchBox value={q} onChange={setQ} placeholder="Имя или email…" />
        </div>
        {matches.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {matches.map((u) => <button key={u.id} onClick={() => { setSelId(u.id); setQ('') }} className="rounded-full border border-white/10 bg-[#2e2e2e] px-3 py-1.5 text-[13px] hover:border-[#F5C800]/40">{userLabel(u)}</button>)}
          </div>
        )}
        {sel ? (
          <div className="rounded-xl border border-white/[0.07] bg-[#262626] p-4">
            <div className="flex items-start justify-between mb-3">
              <div><div className="font-semibold">{userLabel(sel)}</div><div className="text-[12px] text-white/40">{sel.email ?? (sel.phone ? `+${sel.phone}` : '—')}</div></div>
              <button onClick={() => { setSelId(null); onClearFocus() }} className="text-white/35 hover:text-white"><X size={16} /></button>
            </div>
            {det ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <Stat icon={BarChart3} label="Генераций" value={det.operations.length} />
                <Stat label="Пополнений" value={det.payments.length} />
                <Stat label="Способ входа" value={<span className="text-base">{authMethod(sel)}</span>} />
                <Stat label="Регистрация" value={<span className="text-base">{fmtDate(sel.created_at)}</span>} />
              </div>
            ) : <div className="py-4 flex justify-center"><Loader2 size={18} className="animate-spin text-[#F5C800]" /></div>}
          </div>
        ) : <div className="text-[13px] text-white/35">Найдите пользователя, чтобы посмотреть его активность.</div>}
      </Card>
    </div>
  )
}
