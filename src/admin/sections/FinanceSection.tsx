import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown, CreditCard, Coins, Star, ClipboardList, BarChart3 } from 'lucide-react'
import { Card, SectionTitle, Stat, Field, input, Pill, TokenBar } from '../ui'
import { Area, Bars, Donut } from '../Charts'
import { adminFinance, fmtRub, fmtDateTime, userLabel, type FinanceSummary } from '../api'
import type { AISettings } from '@/workspace/settings'

const COLORS = ['#F5C800', '#22C55E', '#60A5FA', '#F472B6']

export default function FinanceSection({ token, setToken, settings, setSettings }: {
  token: string; setToken: (t: string) => void; settings: AISettings; setSettings: (s: AISettings) => void
}) {
  const [tab, setTab] = useState<'income' | 'spend'>('income')
  const [data, setData] = useState<FinanceSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setData(await adminFinance(token)) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const t = data?.totals
  const m = data?.monthly
  const rate = settings.starRate || 1
  const spendCur = Math.round((m?.spendStars.cur ?? 0) * rate)
  const spendPrev = Math.round((m?.spendStars.prev ?? 0) * rate)
  const revenueSeries = (data?.daily ?? []).map((d) => ({ label: d.label, total: d.rub }))
  const spendSeries = (data?.daily ?? []).map((d) => ({ label: d.label, total: d.ops }))
  const byMethod = (data?.byMethod ?? []).map((m, i) => ({ label: m.method, value: Math.round(m.rub), color: COLORS[i % COLORS.length] }))
  const byTool = (data?.byTool ?? []).map((x) => ({ label: x.tool_name || '—', value: x.stars }))

  return (
    <div>
      <SectionTitle title="Финансы" desc="Доходы от пополнений и расход звёзд на генерации, помесячная динамика и диаграммы с сервера." />
      <TokenBar token={token} setToken={setToken} onLoad={load} loading={loading} error={error} />

      {/* ── помесячная сводка (текущий vs прошлый месяц) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        {/* Пополнения */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[11px] uppercase tracking-wider text-[#22C55E] mb-1.5">Пополнения (текущий мес)</div>
            <span className="w-7 h-7 rounded-full border border-[#22C55E]/40 flex items-center justify-center shrink-0"><TrendingUp size={14} className="text-[#22C55E]" /></span>
          </div>
          <div className="font-['Unbounded'] font-bold text-2xl tabular-nums text-[#22C55E]">+{fmtRub(m?.income.cur ?? 0)}</div>
          <div className="text-[11px] text-white/35 mt-1">Прошлый месяц: +{fmtRub(m?.income.prev ?? 0)}</div>
        </div>
        {/* Списания (в ₽ по курсу звезды) */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[11px] uppercase tracking-wider text-[#EF4444] mb-1.5">Списания (текущий мес)</div>
            <span className="w-7 h-7 rounded-full border border-[#EF4444]/40 flex items-center justify-center shrink-0"><TrendingDown size={14} className="text-[#EF4444]" /></span>
          </div>
          <div className="font-['Unbounded'] font-bold text-2xl tabular-nums text-[#EF4444]">−{fmtRub(spendCur)}</div>
          <div className="text-[11px] text-white/35 mt-1">Прошлый месяц: −{fmtRub(spendPrev)} · {(m?.spendStars.cur ?? 0).toLocaleString('ru-RU')} ★</div>
        </div>
        {/* Всего операций за месяц + разбивка */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[11px] uppercase tracking-wider text-white/35 mb-1.5">Всего операций (мес)</div>
            <span className="w-7 h-7 rounded-full border border-[#60A5FA]/40 flex items-center justify-center shrink-0"><ClipboardList size={14} className="text-[#60A5FA]" /></span>
          </div>
          <div className="font-['Unbounded'] font-bold text-2xl tabular-nums">{(m?.ops.cur ?? 0).toLocaleString('ru-RU')}</div>
          <div className="text-[11px] text-white/40 mt-1">1K: {m?.quality['1k'] ?? 0} · 2K: {m?.quality['2k'] ?? 0} · 4K: {m?.quality['4k'] ?? 0} · Видео: {m?.video ?? 0}</div>
        </div>
        {/* Выручка по месяцам */}
        <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/35 mb-2"><BarChart3 size={12} className="text-[#F5C800]" /> Выручка по месяцам</div>
          <div className="space-y-1">
            {(data?.byMonth ?? []).slice(0, 4).map((b) => (
              <div key={b.month} className="flex items-center justify-between text-[13px]"><span className="text-white/45 tabular-nums">{b.month}</span><span className="font-semibold tabular-nums">{fmtRub(b.rub)}</span></div>
            ))}
            {(data?.byMonth ?? []).length === 0 && <div className="text-[12px] text-white/30">{token ? 'Нет данных.' : 'Загрузите по токену.'}</div>}
          </div>
        </div>
      </div>

      <Card className="mb-5"><div className="font-semibold text-sm mb-2">Динамика пополнений (30 дней)</div><Area data={revenueSeries} height={150} color="#22C55E" fmt={fmtRub} label="Пополнения" /></Card>

      <div className="flex gap-2 mb-5">
        {([['income', 'Доходы (пополнения)', TrendingUp], ['spend', 'Расход звёзд', TrendingDown]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setTab(id)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors" style={{ borderColor: tab === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: tab === id ? '#F5C800' : 'rgba(255,255,255,0.6)', background: tab === id ? 'rgba(245,200,0,0.06)' : 'transparent' }}><Icon size={15} /> {label}</button>
        ))}
      </div>

      {tab === 'income' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Stat icon={TrendingUp} label="Доход" value={fmtRub(t?.revenue ?? 0)} sub={`${t?.payments ?? 0} платежей`} accent />
            <Stat icon={Coins} label="ARPU" value={fmtRub((t?.revenue ?? 0) / Math.max(t?.users ?? 1, 1))} sub="на пользователя" />
            <Stat icon={Star} label="Списано звёзд" value={(t?.stars ?? 0).toLocaleString('ru-RU')} sub={`${t?.n ?? 0} генераций`} />
            <Stat label="Пользователей" value={t?.users ?? 0} />
          </div>
          <div className="grid lg:grid-cols-2 gap-4 mb-4">
            <Card><div className="font-semibold text-sm mb-4">Доход по способам оплаты</div>{byMethod.length ? <Donut data={byMethod} fmt={fmtRub} /> : <div className="text-[12px] text-white/30">Пока нет успешных платежей.</div>}</Card>
            <Card>
              <div className="flex items-center gap-2 mb-3"><CreditCard size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Подключение ЮKassa</span></div>
              <div className="space-y-3">
                <Field label="shopId"><input value={settings.yookassa.shopId} onChange={(e) => setSettings({ ...settings, yookassa: { ...settings.yookassa, shopId: e.target.value } })} placeholder="123456" className={input} /></Field>
                <Field label="Секретный ключ" hint="Задаётся в .env сервера (YK_SHOP_ID / YK_SECRET). Поле здесь — для заметки.">
                  <input type="password" value={settings.yookassa.secret} onChange={(e) => setSettings({ ...settings, yookassa: { ...settings.yookassa, secret: e.target.value } })} placeholder="live_..." className={input} />
                </Field>
                <Pill tone={settings.yookassa.shopId ? 'green' : 'neutral'}>{settings.yookassa.shopId ? 'реквизиты заданы' : 'тестовый режим'}</Pill>
              </div>
            </Card>
          </div>

          <Card>
            <div className="font-semibold text-sm mb-3">Последние платежи</div>
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1 [scrollbar-width:thin]">
              {(data?.payments ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate text-white/70">{userLabel({ name: p.user_name, email: p.user_email })}</span>
                  <span className="text-white/40 text-[12px] mr-3">{fmtDateTime(p.created_at)}</span>
                  <span className="flex items-center gap-2 shrink-0"><span className="text-[#22C55E] font-semibold">{fmtRub(p.rub)}</span><span className="text-white/40">+{p.stars}★</span><Pill tone={p.status === 'Успешно' ? 'green' : p.status === 'Ожидание' ? 'yellow' : 'red'}>{p.method}</Pill></span>
                </div>
              ))}
              {(data?.payments ?? []).length === 0 && <div className="text-[12px] text-white/30">{token ? 'Платежей пока нет.' : 'Загрузите данные по токену.'}</div>}
            </div>
          </Card>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Stat icon={Star} label="Списано звёзд" value={(t?.stars ?? 0).toLocaleString('ru-RU')} accent />
            <Stat icon={TrendingDown} label="Генераций" value={t?.n ?? 0} />
            <Stat label="Ср. списание" value={`${((t?.stars ?? 0) / Math.max(t?.n ?? 1, 1)).toFixed(1)} ★`} />
            <Stat label="Доход" value={fmtRub(t?.revenue ?? 0)} />
          </div>
          <Card className="mb-4"><div className="font-semibold text-sm mb-2">Генерации по дням (30 дней)</div><Area data={spendSeries} height={150} color="#F5C800" label="Генераций" /></Card>
          <Card><div className="font-semibold text-sm mb-4">Расход звёзд по инструментам</div>{byTool.length ? <Bars data={byTool} /> : <div className="text-[12px] text-white/30">Пока нет операций.</div>}</Card>
        </>
      )}
    </div>
  )
}
