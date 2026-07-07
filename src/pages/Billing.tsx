import { useEffect, useState } from 'react'
// import { Link } from 'react-router-dom' // ОТКЛЮЧЕНО вместе с баннером подписки
import { motion, AnimatePresence } from 'framer-motion'
import { Star, Sparkles, Check, CreditCard, Loader2, ShieldCheck, Coins, X, QrCode, ExternalLink } from 'lucide-react'
import StudioToast from '@/workspace/StudioToast'
import { useStudio } from '@/workspace/studioStore'
import { useAuth, syncBalance } from '@/lib/auth'
import { TOOLS, toolTotalCost, toolStages, type ToolDef } from '@/workspace/tools'
import { getBillingInfo, getBillingHistory, getPaymentsPage, topup, topupSbp, fmtRub, fmtDateTime, type BillingInfo, type Payment, type SbpParams } from '@/lib/billing'
import AppFooter from '@/components/AppFooter'

/* Robokassa.pay.startOp — глобал из их скрипта (грузим лениво при открытии СБП-модалки) */
declare global { interface Window { Robokassa?: { pay: { startOp: (o: Record<string, unknown>) => void } } } }
const ROBO_SCRIPT = 'https://auth.robokassa.ru/merchant/bundle/robokassa-iframe-badge.js'
let roboScriptPromise: Promise<void> | null = null
const loadRoboScript = () => {
  if (window.Robokassa?.pay) return Promise.resolve()
  if (!roboScriptPromise) roboScriptPromise = new Promise<void>((ok, err) => {
    const sc = document.createElement('script'); sc.src = ROBO_SCRIPT
    sc.onload = () => ok(); sc.onerror = () => { roboScriptPromise = null; err(new Error('Не удалось загрузить платёжный модуль')) }
    document.head.appendChild(sc)
  })
  return roboScriptPromise
}

/* стоимость инструмента — сумма этапов (настраивается в админке, тянется с сервера) */
const toolPrice = (id: string) => toolTotalCost(id)

/* человекочитаемый способ оплаты — без названий платёжных провайдеров */
const methodLabel = (m: string) =>
  m === 'Robokassa' ? 'Карта / СБП' : m === 'ЮKassa' ? 'Картой онлайн' : m === 'Вручную (админ)' ? 'Начисление' : m.startsWith('Подписка') ? 'Подписка' : m

const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
const ACCENT = '#F5C800'

export default function Billing() {
  const balance = useStudio((s) => s.balance)
  const setToast = useStudio((s) => s.setToast)
  const user = useAuth((s) => s.user)
  const [info, setInfo] = useState<BillingInfo | null>(null)
  const [payments, setPayments] = useState<Payment[]>([])
  const [payTotal, setPayTotal] = useState(0)
  const [payBusy, setPayBusy] = useState(false)
  const [custom, setCustom] = useState(300)
  const [paying, setPaying] = useState<string | null>(null) // id пакета или 'custom'
  const [toolInfo, setToolInfo] = useState<ToolDef | null>(null) // модалка «описание + этапы + цены»

  // история пополнений: первые 15, «Прогрузить ещё» подгружает по 15
  const reload = () => { getPaymentsPage(15, 0).then((r) => { setPayments(r.payments); setPayTotal(r.total) }).catch(() => {}) }
  const loadMorePays = async () => {
    setPayBusy(true)
    try { const r = await getPaymentsPage(15, payments.length); setPayments((p) => [...p, ...r.payments]); setPayTotal(r.total) } catch { /* сеть */ }
    finally { setPayBusy(false) }
  }
  useEffect(() => {
    getBillingInfo().then(setInfo).catch(() => {})
    reload()
  }, [])

  // возврат после оплаты: подтягиваем свежий баланс — зачисление на стороне сервера
  useEffect(() => {
    const st = new URLSearchParams(window.location.search).get('status')
    if (!st) return
    if (st === 'fail') setToast({ text: 'Платёж не завершён', icon: 'cpu' })
    else getBillingHistory().then((h) => { syncBalance(h.balance); reload(); setToast({ text: 'Оплата обработана — баланс обновлён', icon: 'sparkles' }) }).catch(() => {})
    window.history.replaceState(null, '', window.location.pathname)
  }, []) // eslint-disable-line

  const rate = info?.rate ?? 2

  // диапазон и заполнение ползунка «Своё количество» (iOS-стиль)
  const sliderMin = info?.custom.min ?? 100
  const sliderMax = 2000
  const sliderPct = Math.min(100, Math.max(0, ((custom - sliderMin) / (sliderMax - sliderMin)) * 100))
  // ширина жёлтой заливки = ровно до центра белого бегунка (учёт его радиуса 26/2),
  // так край заливки всегда спрятан под шариком и не «недоходит/перескакивает»
  const sliderOff = (0.5 - sliderPct / 100) * 26
  const sliderFill = `calc(${sliderPct}% ${sliderOff >= 0 ? '+' : '-'} ${Math.abs(sliderOff).toFixed(2)}px)`

  const buy = async (args: { packageId?: string; stars?: number }, key: string) => {
    setPaying(key)
    try {
      const r = await topup(args)
      if (r.dev) { setToast({ text: `Тестовый режим: +${r.credited} ★ зачислено`, icon: 'sparkles' }); reload() }
      // в боевом режиме произойдёт redirect на страницу оплаты платёжного сервиса
    } catch (e) {
      setToast({ text: (e as Error).message || 'Не удалось создать платёж', icon: 'cpu' })
    } finally { setPaying(null) }
  }

  /* ── СБП: QR прямо на сайте (startOp), зачисление после оплаты — поллинг баланса ── */
  const [sbp, setSbp] = useState<SbpParams | null>(null)     // открытая СБП-модалка
  const [sbpLink, setSbpLink] = useState('')                 // платёжная ссылка (кнопка «Открыть банк»)
  const [sbpErr, setSbpErr] = useState('')
  const paySbp = async (args: { packageId?: string; stars?: number }, key: string) => {
    setPaying(key + ':sbp'); setSbpErr(''); setSbpLink('')
    try {
      const [p] = await Promise.all([topupSbp(args), loadRoboScript()])
      setSbp(p)
      // startOp — после рендера контейнера под QR
      setTimeout(() => {
        try {
          window.Robokassa!.pay.startOp({
            paymentMethod: 'SBP', merchantLogin: p.merchantLogin, outSum: p.outSum, invId: p.invId,
            email: p.email, receipt: p.receipt, signature: p.signature,
            qrContainerId: 'sbp-qr-container', qrContainerSize: 280,
            onpaymentlink: (url: string) => setSbpLink(String(url)),
            onerror: () => setSbpErr('Не удалось создать СБП-платёж — попробуйте позже или оплатите картой'),
          })
        } catch { setSbpErr('Не удалось запустить СБП-оплату') }
      }, 60)
    } catch (e) {
      setToast({ text: (e as Error).message || 'Не удалось создать платёж', icon: 'cpu' })
    } finally { setPaying(null) }
  }
  // пока модалка открыта — ждём зачисления (ResultURL) и закрываем с успехом
  useEffect(() => {
    if (!sbp) return
    const started = balance
    const iv = window.setInterval(async () => {
      try {
        const h = await getBillingHistory()
        if (h.balance > started) {
          syncBalance(h.balance); reload()
          setToast({ text: `Оплата прошла! +${sbp.stars} ★ зачислено`, icon: 'sparkles' })
          setSbp(null)
        }
      } catch { /* сеть — попробуем в следующий тик */ }
    }, 4000)
    return () => window.clearInterval(iv)
  }, [sbp]) // eslint-disable-line

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 left-[15%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.07), transparent 70%)' }} />

      <div className="relative max-w-4xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        {/* текущий баланс */}
        <div className="text-center mb-10">
          <h1 className="font-['Unbounded'] font-bold text-3xl sm:text-4xl">Баланс: <span className="text-[#F5C800]">{balance} ★</span></h1>
          <p className="text-white/50 text-sm mt-3 max-w-md mx-auto">Звёзды списываются за генерации. Курс: <span className="text-white/80 font-semibold">1 ★ = {rate} ₽</span></p>
        </div>

        {/* тарифные пакеты */}
        <div className="grid sm:grid-cols-3 gap-4">
          {info ? info.packages.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}
              className="relative rounded-3xl border p-6 flex flex-col"
              style={{ borderColor: p.popular ? ACCENT : 'rgba(255,255,255,0.08)', background: p.popular ? 'rgba(245,200,0,0.05)' : '#242424', boxShadow: p.popular ? '0 16px 48px rgba(245,200,0,0.08)' : 'none' }}>
              {p.popular && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#F5C800] text-[#111] text-[10px] font-bold uppercase tracking-wider px-3 py-1">Популярный</span>}
              <div className="font-['Unbounded'] font-bold text-lg">{p.name}</div>
              <div className="flex items-baseline gap-1.5 mt-3">
                <span className="font-['Unbounded'] font-black text-3xl text-[#F5C800]">{p.stars}</span>
                <Star size={18} className="text-[#F5C800]" fill="currentColor" />
                {p.bonus > 0 && <span className="text-[13px] text-[#22C55E] font-semibold">+{p.bonus} бонус</span>}
              </div>
              <div className="text-white/45 text-[13px] mt-2">{p.hint}</div>
              <div className="mt-4 text-2xl font-bold">{fmtRub(p.rub)}</div>
              {p.bonus > 0 && <div className="text-[11px] text-white/35 mt-0.5">≈ {(p.rub / (p.stars + p.bonus)).toFixed(2)} ₽ за звезду</div>}
              <button onClick={() => buy({ packageId: p.id }, p.id)} disabled={paying !== null}
                className="mt-5 w-full flex items-center justify-center gap-2 rounded-xl py-3 font-['Unbounded'] font-bold text-sm transition-colors disabled:opacity-50"
                style={{ background: p.popular ? ACCENT : 'rgba(255,255,255,0.06)', color: p.popular ? '#111' : '#fff', border: p.popular ? 'none' : '1px solid rgba(255,255,255,0.1)' }}>
                {paying === p.id ? <Loader2 size={16} className="animate-spin" /> : <><CreditCard size={15} /> Купить</>}
              </button>
              <button onClick={() => paySbp({ packageId: p.id }, p.id)} disabled={paying !== null}
                className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[12.5px] font-semibold border border-white/10 text-white/70 hover:border-[#F5C800]/40 hover:text-[#F5C800] transition-colors disabled:opacity-50">
                {paying === p.id + ':sbp' ? <Loader2 size={14} className="animate-spin" /> : <><QrCode size={14} /> Оплатить по СБП</>}
              </button>
            </motion.div>
          )) : [0, 1, 2].map((i) => (
            <div key={i} className="rounded-3xl border border-white/[0.08] bg-[#242424] p-6 animate-pulse">
              <div className="h-4 w-20 bg-white/10 rounded" />
              <div className="h-8 w-24 bg-white/10 rounded mt-4" />
              <div className="h-3 w-32 bg-white/[0.07] rounded mt-3" />
              <div className="h-6 w-16 bg-white/10 rounded mt-4" />
              <div className="h-11 w-full bg-white/10 rounded-xl mt-5" />
            </div>
          ))}
        </div>

        {/* ОТКЛЮЧЕНО: баннер подписки «Для организаций» (вернуть при включении фичи)
        <Link to="/app/subscription" className="group mt-6 flex items-center gap-4 rounded-3xl border border-[#F5C800]/25 bg-gradient-to-r from-[#F5C800]/[0.08] to-transparent p-5 sm:p-6 hover:border-[#F5C800]/50 transition-colors">
          <span className="w-11 h-11 rounded-xl bg-[#F5C800]/15 border border-[#F5C800]/30 flex items-center justify-center shrink-0"><Crown size={20} className="text-[#F5C800]" /></span>
          <div className="flex-1 min-w-0">
            <div className="font-['Unbounded'] font-bold text-[15px]">Для организаций — подписка</div>
            <div className="text-[13px] text-white/50 mt-0.5">Фиксированная цена в месяц, лимит расходов в ★ и выгода до 55% к обычному курсу</div>
          </div>
          <span className="shrink-0 flex items-center gap-1.5 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-[13px] px-4 py-2.5 group-hover:bg-[#e0b400] transition-colors">Подробнее</span>
        </Link>
        */}

        {/* произвольная сумма */}
        <div className="mt-6 rounded-3xl border border-white/[0.08] bg-[#242424] p-5 sm:p-6">
          <div className="flex items-center gap-2 font-semibold text-sm mb-5"><Sparkles size={15} className="text-[#F5C800]" /> Своё количество</div>
          {/* ползунок — на всю ширину (стабильная раскладка, кнопка не зависит от его длины) */}
          <input
            type="range" min={sliderMin} max={sliderMax} step={10} value={Math.min(custom, sliderMax)}
            onChange={(e) => setCustom(+e.target.value)}
            className="ios-range w-full block"
            style={{ backgroundSize: `${sliderFill} 100%` }}
          />
          {/* контролы: число + сумма слева, кнопка прижата вправо — не двигается при смене суммы */}
          <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <input type="number" min={sliderMin} value={custom} onChange={(e) => setCustom(Math.max(0, +e.target.value))} className="w-24 shrink-0 bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50 text-center font-semibold" />
              <span className="text-white/45 text-sm whitespace-nowrap">★ = <span className="text-white font-semibold tabular-nums">{fmtRub(custom * rate)}</span></span>
            </div>
            <div className="flex gap-2 w-full sm:w-auto sm:ml-auto shrink-0">
              <button onClick={() => paySbp({ stars: custom }, 'custom')} disabled={paying !== null || custom < sliderMin}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 border border-white/12 text-white/75 hover:border-[#F5C800]/40 hover:text-[#F5C800] font-semibold text-[13px] px-4 py-3 rounded-xl transition-colors disabled:opacity-40">
                {paying === 'custom:sbp' ? <Loader2 size={15} className="animate-spin" /> : <><QrCode size={15} /> СБП</>}
              </button>
              <button onClick={() => buy({ stars: custom }, 'custom')} disabled={paying !== null || custom < sliderMin}
                className="flex-1 sm:flex-none sm:min-w-[150px] flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-5 py-3 rounded-xl disabled:opacity-40">
                {paying === 'custom' ? <Loader2 size={16} className="animate-spin" /> : 'Пополнить'}
              </button>
            </div>
          </div>
        </div>

        {/* стоимость всех инструментов */}
        <div className="mt-6 rounded-3xl border border-white/[0.08] bg-[#242424] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2 font-semibold text-sm"><Coins size={15} className="text-[#F5C800]" /> Стоимость инструментов</div>
            <span className="text-[11.5px] text-white/35">цены в звёздах за одну генерацию</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {TOOLS.map((t, i) => (
              <motion.button key={t.id} type="button" onClick={() => setToolInfo(t)}
                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.03 * i }}
                className="group flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-[#2a2a2a] px-3.5 py-3 hover:border-[#F5C800]/40 hover:bg-[#2e2e2e] transition-colors text-left cursor-pointer">
                <span className="w-9 h-9 rounded-xl bg-[#F5C800]/[0.08] border border-[#F5C800]/15 flex items-center justify-center shrink-0">
                  <t.icon size={16} className="text-[#F5C800]" />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium truncate">{t.name}</div>
                  <div className="text-[10.5px] text-white/35 uppercase tracking-wider">{t.tag}</div>
                </div>
                {t.id === 'tool-11' ? (
                  <span className="rounded-full bg-[#F5C800]/10 border border-[#F5C800]/25 px-2.5 py-1 text-[11px] font-semibold text-[#F5C800] shrink-0">по токенам</span>
                ) : (
                  <span className="flex items-center gap-1 rounded-full bg-[#F5C800]/10 border border-[#F5C800]/25 px-2.5 py-1 text-[12px] font-bold text-[#F5C800] tabular-nums shrink-0">
                    {toolPrice(t.id)} <Star size={10} fill="currentColor" />
                  </span>
                )}
              </motion.button>
            ))}
          </div>
          <p className="text-[11px] text-white/30 mt-3.5">Нажмите на инструмент — покажем описание, этапы и стоимость каждого этапа.</p>
        </div>

        {/* история пополнений */}
        <div className="mt-10">
          <div className="flex items-center gap-2 font-semibold text-sm mb-3"><ShieldCheck size={15} className="text-[#F5C800]" /> История пополнений</div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#242424] overflow-hidden">
            {payments.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-white/30">Пополнений пока нет</div>
            ) : (
              <div className="divide-y divide-white/[0.05] max-h-96 overflow-y-auto nice-scroll">
                {payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-5 py-3 text-[13.5px]">
                    <span className="text-white/55">{fmtDateTime(p.created_at)}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-[#F5C800] font-semibold">+{p.stars} ★</span>
                      <span className="text-white/45">{fmtRub(p.rub)}</span>
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${p.status === 'Успешно' ? 'border-[#22C55E]/25 text-[#22C55E] bg-[#22C55E]/10' : p.status === 'Ожидание' ? 'border-[#F5C800]/25 text-[#F5C800] bg-[#F5C800]/10' : 'border-[#EF4444]/25 text-[#EF4444] bg-[#EF4444]/10'}`}>{p.status === 'Успешно' && <Check size={11} />}{methodLabel(p.method)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {payments.length > 0 && payments.length < payTotal && (
              <button onClick={loadMorePays} disabled={payBusy} className="w-full flex items-center justify-center gap-2 py-3 text-[12.5px] text-white/55 hover:text-white border-t border-white/[0.06] transition-colors disabled:opacity-40">
                {payBusy ? <Loader2 size={13} className="animate-spin" /> : null} Прогрузить ещё ({payTotal - payments.length})
              </button>
            )}
          </div>
          {user?.email && <p className="text-[11.5px] text-white/30 mt-3">Чеки приходят на {user.email}. Оплата проходит через защищённый платёжный сервис — мы не храним данные карт.</p>}
        </div>
      </div>

      {/* ── модалка инструмента: описание, этапы и стоимость этапов ── */}
      <AnimatePresence>
        {toolInfo && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[3000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setToolInfo(null)} />
            <motion.div initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-white/[0.08] bg-[#1f1f1f] shadow-2xl">
              <button onClick={() => setToolInfo(null)} className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors z-10"><X size={17} /></button>

              <div className="p-6 sm:p-7">
                <div className="flex items-center gap-3.5 mb-3">
                  <span className="w-12 h-12 rounded-2xl bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center shrink-0"><toolInfo.icon size={22} className="text-[#F5C800]" /></span>
                  <div className="min-w-0">
                    <div className="font-['Unbounded'] font-bold text-lg leading-tight">{toolInfo.name}</div>
                    <span className="inline-block mt-1 rounded-full bg-white/[0.05] border border-white/10 px-2.5 py-0.5 text-[10px] uppercase tracking-wider text-white/50">{toolInfo.tag}</span>
                  </div>
                </div>
                <p className="text-[13.5px] text-white/60 leading-relaxed">{toolInfo.desc}</p>

                {toolInfo.id === 'tool-11' ? (
                  <div className="mt-5 rounded-2xl border border-[#F5C800]/20 bg-[#F5C800]/[0.05] p-4">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F5C800] mb-1.5"><Coins size={14} /> Оплата по токенам</div>
                    <p className="text-[12.5px] text-white/55 leading-relaxed">Стоимость каждого ответа зависит от выбранной нейросети и длины диалога: считаем реальные токены запроса и ответа. Цена списывается звёздами после ответа и видна под каждым сообщением.</p>
                  </div>
                ) : (
                  <>
                    <div className="text-[11px] uppercase tracking-wider text-white/40 mt-6 mb-2.5">Этапы и стоимость</div>
                    <div className="rounded-2xl border border-white/[0.06] overflow-hidden">
                      {toolStages(toolInfo.id).map((st, i) => (
                        <div key={st.id} className={`flex items-center gap-3 px-4 py-3 bg-[#262626] ${i > 0 ? 'border-t border-white/[0.05]' : ''}`}>
                          <span className="w-6 h-6 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center text-[11px] font-bold text-[#F5C800] shrink-0">{i + 1}</span>
                          <span className="flex-1 text-[13px] text-white/75">{st.label}</span>
                          {st.cost === 0
                            ? <span className="rounded-full bg-[#22C55E]/12 border border-[#22C55E]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[#22C55E] shrink-0">бесплатно</span>
                            : <span className="flex items-center gap-1 text-[13px] font-bold text-[#F5C800] tabular-nums shrink-0">{st.cost} <Star size={11} fill="currentColor" /></span>}
                        </div>
                      ))}
                      <div className="flex items-center justify-between px-4 py-3 bg-[#F5C800]/[0.06] border-t border-[#F5C800]/15">
                        <span className="text-[13px] font-semibold">Итого за {toolInfo.id === 'tool-2' ? 'изображение' : (toolInfo.id === 'tool-7' || toolInfo.id === 'tool-10') ? 'вариант' : 'генерацию'}</span>
                        <span className="flex items-center gap-1 font-['Unbounded'] font-bold text-[15px] text-[#F5C800] tabular-nums">{toolPrice(toolInfo.id)} <Star size={12} fill="currentColor" /></span>
                      </div>
                    </div>
                    <p className="text-[11px] text-white/30 mt-3 leading-relaxed">Итог зависит от числа изображений/вариантов — точная сумма всегда видна на кнопке перед запуском этапа. Анализ фото бесплатный.</p>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── СБП-модалка: QR + ссылка в банк; закрывается сама после зачисления ── */}
      <AnimatePresence>
        {sbp && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[3200] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setSbp(null)} />
            <motion.div initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-sm rounded-3xl border border-white/[0.08] bg-[#1f1f1f] shadow-2xl p-6 text-center">
              <button onClick={() => setSbp(null)} className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={17} /></button>
              <div className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-lg"><QrCode size={19} className="text-[#F5C800]" /> Оплата по СБП</div>
              <p className="text-[13px] text-white/50 mt-1.5">{sbp.stars} ★ · {fmtRub(sbp.rub)} — отсканируйте QR в приложении банка</p>
              <div id="sbp-qr-container" className="mx-auto mt-4 w-[280px] min-h-[280px] rounded-2xl bg-white p-2 flex items-center justify-center">
                {sbpErr ? null : <Loader2 size={22} className="animate-spin text-black/30" />}
              </div>
              {sbpErr && <p className="text-[12.5px] text-[#EF4444] mt-3">{sbpErr}</p>}
              {sbpLink && (
                <a href={sbpLink} target="_blank" rel="noreferrer" className="mt-4 w-full flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm py-3 rounded-xl">
                  <ExternalLink size={15} /> Открыть приложение банка
                </a>
              )}
              <p className="flex items-center justify-center gap-1.5 text-[11.5px] text-white/35 mt-4"><Loader2 size={11} className="animate-spin" /> Ждём оплату — звёзды зачислятся автоматически</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AppFooter />
      <StudioToast />
    </div>
  )
}
