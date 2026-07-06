import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Crown, Check, Loader2, RefreshCw, Calendar, X, Star, Send, User, AtSign, MessageSquare, ArrowRight } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio } from '@/workspace/studioStore'
import { useAuth, sendSupport } from '@/lib/auth'
import { COMPANY } from '@/lib/company'
import AppFooter from '@/components/AppFooter'
import StudioToast from '@/workspace/StudioToast'
import { fetchOrgPlans, mySubscription, cancelSubscription, type OrgPlan, type MySub } from '@/lib/subscription'

const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage: 'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
const fmtD = (ts: number) => new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
const fmtN = (n: number) => n.toLocaleString('ru-RU')

export default function Subscription() {
  const s = useStudio()
  const user = useAuth((st) => st.user)
  const [plans, setPlans] = useState<OrgPlan[]>([])
  const [sub, setSub] = useState<MySub | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'cancel' | 'send' | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  // модалка «Оформить»: данные + причина → Telegram с подготовленным сообщением
  const [reqPlan, setReqPlan] = useState<OrgPlan | null>(null)
  const [reqName, setReqName] = useState('')
  const [reqContact, setReqContact] = useState('')
  const [reqReason, setReqReason] = useState('')
  const [reqDone, setReqDone] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const [p, m] = await Promise.all([fetchOrgPlans(), mySubscription()])
      setPlans(p); setSub(m.sub)
      s.setSubLeft(m.sub && m.sub.status !== 'expired' ? m.sub.left : 0)
    } catch { /* сеть */ }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line
  useEffect(() => { if (reqPlan) { setReqName((n) => n || user?.name || ''); setReqDone(false) } }, [reqPlan, user])

  const doCancel = async () => {
    setBusy('cancel'); setConfirmCancel(false)
    try { const r = await cancelSubscription(); setSub(r.sub); s.setToast({ text: 'Продление отключено — подписка действует до конца периода', icon: 'check' }) }
    catch (e) { s.setToast({ text: (e as Error).message || 'Ошибка', icon: 'cpu' }) }
    finally { setBusy(null) }
  }

  /* заявка: фиксируем в поддержке (привязана к аккаунту) и открываем Telegram с готовым сообщением */
  const tgText = (p: OrgPlan) =>
    `Здравствуйте! Хочу оформить подписку «${p.name}» (${fmtN(p.priceRub)} ₽/мес, ${fmtN(p.starsLimit)} ★).\n` +
    `Мой ID: ${user?.publicId || user?.id || '—'}\n` +
    (reqName.trim() ? `Имя/компания: ${reqName.trim()}\n` : '') +
    (reqReason.trim() ? `Задача: ${reqReason.trim()}` : '')
  const submitRequest = async () => {
    if (!reqPlan) return
    setBusy('send')
    try {
      await sendSupport({
        name: reqName.trim() || undefined,
        network: 'Telegram',
        contact: reqContact.trim() || 'уточнит в Telegram',
        message: `Заявка на подписку «${reqPlan.name}» (${fmtN(reqPlan.priceRub)} ₽/мес, ${fmtN(reqPlan.starsLimit)} ★). ${reqReason.trim() ? `Задача: ${reqReason.trim()}` : ''}`,
      }).catch(() => { /* заявка не критична — главное открыть TG */ })
      window.open(`${COMPANY.supportTgUrl}?text=${encodeURIComponent(tgText(reqPlan))}`, '_blank', 'noopener')
      setReqDone(true)
    } finally { setBusy(null) }
  }
  const closeReq = () => { setReqPlan(null); setReqReason(''); setReqContact(''); setReqDone(false) }

  const pct = sub ? Math.min(100, Math.round((sub.spent / Math.max(1, sub.limit)) * 100)) : 0

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[640px] h-[420px] rounded-full blur-[120px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.06), transparent 70%)' }} />
      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-16">
        <div className="mb-6"><PageBack /></div>
        <div className="flex items-center gap-3.5 mb-2">
          <span className="w-11 h-11 rounded-2xl bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center shrink-0"><Crown size={21} className="text-[#F5C800]" /></span>
          <div>
            <h1 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl leading-tight">Подписка</h1>
            <p className="text-white/40 text-[13px]">Для организаций и активных продавцов</p>
          </div>
        </div>
        <p className="text-white/50 text-sm mb-8 max-w-xl">Фиксированная цена в месяц, лимит расходов в звёздах и выгода до 55%. Условия подбираем индивидуально — оставьте заявку, обсудим в Telegram.</p>

        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 size={24} className="animate-spin text-[#F5C800]" /></div>
        ) : (
          <>
            {/* ── текущая подписка ── */}
            {sub && (
              <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-[#262626] to-[#222] shadow-xl mb-8 overflow-hidden">
                <div className="p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="w-12 h-12 rounded-2xl bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center shrink-0"><Crown size={21} className="text-[#F5C800]" /></span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-['Unbounded'] font-bold text-[17px]">{sub.planName}</span>
                          {sub.status === 'active'
                            ? <span className="rounded-full bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#22C55E] px-2.5 py-[3px] text-[11px] font-semibold">Активна</span>
                            : <span className="rounded-full bg-[#F5C800]/12 border border-[#F5C800]/30 text-[#F5C800] px-2.5 py-[3px] text-[11px] font-semibold">До конца периода</span>}
                        </div>
                        <div className="text-[13.5px] mt-1"><span className="text-white/60">{fmtN(sub.priceRub)} ₽/мес</span>{sub.discount > 0 && <span className="text-[#F5C800]"> · выгода {sub.discount}%</span>}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button onClick={load} className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] text-white/60 hover:text-white hover:bg-white/[0.05] transition-colors"><RefreshCw size={13} /> Обновить</button>
                      {sub.status === 'active' && (
                        <button onClick={() => setConfirmCancel(true)} disabled={busy === 'cancel'} className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] text-white/60 hover:text-[#EF4444] hover:bg-[#EF4444]/[0.06] transition-colors disabled:opacity-40">
                          {busy === 'cancel' ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />} Отменить
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[13px] text-white/50 mt-4"><Calendar size={13.5} className="text-white/30" /> Период: {fmtD(sub.startsAt)} – {fmtD(sub.endsAt)}</div>
                </div>

                <div className="border-t border-white/[0.06] bg-black/10 px-5 sm:px-6 py-4">
                  <div className="flex items-end justify-between mb-2.5 gap-3 flex-wrap">
                    <span className="text-[13px] text-white/45">Лимит расходов</span>
                    <span className="text-[14px] tabular-nums"><span className="font-semibold">{fmtN(sub.spent)} ★</span><span className="text-white/35"> / {fmtN(sub.limit)} ★</span> <span className="text-white/30">({pct}%)</span></span>
                  </div>
                  <div className="h-[7px] rounded-full bg-white/[0.07] overflow-hidden">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${Math.max(1.5, pct)}%` }} transition={{ duration: 0.8, ease: 'easeOut' }} className="h-full rounded-full" style={{ background: pct > 90 ? '#EF4444' : 'linear-gradient(90deg,#F5C800,#FF9A00)' }} />
                  </div>
                  <p className="text-[11.5px] text-white/30 mt-2.5">Генерации списываются из лимита подписки, затем — с личного баланса ({s.balance} ★).</p>
                </div>
              </motion.div>
            )}

            {/* ── планы ── */}
            <div className="flex items-end justify-between mb-4">
              <div className="text-[12px] uppercase tracking-wider text-white/40">{sub ? 'Сменить условия' : 'Планы подписки'}</div>
              <div className="text-[12px] text-white/30 hidden sm:block">оформление — через менеджера в Telegram</div>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              {plans.map((p, i) => {
                const cur = sub && sub.planName === p.name && sub.status !== 'expired'
                const popular = i === 1
                return (
                  <motion.div key={p.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}
                    className={`relative rounded-3xl p-5 sm:p-6 flex flex-col bg-[#242424] ${popular ? 'border-2 border-[#F5C800]/60 shadow-[0_0_36px_rgba(245,200,0,0.10)]' : 'border border-white/[0.08]'}`}>
                    {popular && <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#F5C800] text-[#111] text-[10.5px] font-black uppercase tracking-widest px-3 py-1">Популярный</span>}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-['Unbounded'] font-bold text-[15px]">{p.name}</span>
                      {p.discount > 0 && <span className="rounded-full bg-[#22C55E]/12 border border-[#22C55E]/25 text-[#22C55E] text-[11px] font-bold px-2 py-0.5">−{p.discount}%</span>}
                    </div>
                    <div className="mt-3 flex items-baseline gap-1"><span className="font-['Unbounded'] font-black text-[26px] leading-none">{fmtN(p.priceRub)}</span><span className="text-white/45 text-[13px]">₽/мес</span></div>
                    <div className="mt-2 inline-flex items-center gap-1.5 text-[13px]"><Star size={13} className="text-[#F5C800]" fill="currentColor" /><span className="font-semibold text-[#F5C800]">{fmtN(p.starsLimit)} ★</span><span className="text-white/40">лимит в месяц</span></div>
                    <div className="h-px bg-white/[0.06] my-4" />
                    <ul className="space-y-2 flex-1">
                      {p.features.map((f, k) => (
                        <li key={k} className="flex items-start gap-2 text-[12.5px] text-white/65">
                          <span className="w-[18px] h-[18px] rounded-md bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center shrink-0 mt-[1px]"><Check size={10} className="text-[#F5C800]" strokeWidth={3} /></span>
                          {f}
                        </li>
                      ))}
                    </ul>
                    <button onClick={() => setReqPlan(p)}
                      className={`mt-5 w-full py-3 rounded-xl font-['Unbounded'] font-bold text-[13px] flex items-center justify-center gap-2 transition-colors ${cur ? 'border border-[#F5C800]/40 text-[#F5C800] hover:bg-[#F5C800]/[0.06]' : popular ? 'bg-[#F5C800] text-[#111] hover:bg-[#e0b400]' : 'bg-white/[0.06] border border-white/10 text-white hover:border-[#F5C800]/40'}`}>
                      {cur ? 'Обсудить условия' : 'Оформить'} <ArrowRight size={15} />
                    </button>
                  </motion.div>
                )
              })}
              {plans.length === 0 && <div className="sm:col-span-3 text-center text-sm text-white/30 py-8">Планы временно недоступны</div>}
            </div>
            <p className="text-[11.5px] text-white/30 mt-6 leading-relaxed">Подписки оформляются индивидуально: нажмите «Оформить» — мы откроем Telegram с готовым сообщением (в нём ваш ID). Менеджер согласует условия и активирует подписку. Отмена — доступ сохраняется до конца оплаченного периода.</p>
          </>
        )}
      </div>

      {/* ── модалка «Оформить»: данные + причина → Telegram ── */}
      <AnimatePresence>
        {reqPlan && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[3000] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={closeReq} />
            <motion.div initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-white/[0.08] bg-[#1A1A1A] p-6 sm:p-7 shadow-2xl">
              <button onClick={closeReq} className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={17} /></button>

              {reqDone ? (
                <div className="py-6 flex flex-col items-center text-center">
                  <motion.div initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 14 }} className="w-16 h-16 rounded-full bg-[#F5C800] flex items-center justify-center mb-5"><Send size={26} className="text-[#111]" /></motion.div>
                  <h3 className="font-['Unbounded'] font-bold text-xl mb-2">Продолжите в Telegram</h3>
                  <p className="text-white/45 text-sm max-w-[300px] leading-relaxed">Мы открыли чат с менеджером — отправьте подготовленное сообщение. Если Telegram не открылся:</p>
                  <a href={`${COMPANY.supportTgUrl}?text=${encodeURIComponent(tgText(reqPlan))}`} target="_blank" rel="noreferrer" className="mt-4 flex items-center gap-2 rounded-xl px-5 py-3 font-semibold text-sm" style={{ background: 'linear-gradient(135deg,#2AABEE,#229ED9)', color: '#fff' }}><Send size={16} /> Открыть Telegram</a>
                  <button onClick={closeReq} className="mt-4 text-[12.5px] text-white/40 hover:text-white">Закрыть</button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 mb-1">
                    <span className="w-9 h-9 rounded-xl bg-[#F5C800]/15 border border-[#F5C800]/30 flex items-center justify-center"><Crown size={17} className="text-[#F5C800]" /></span>
                    <h3 className="font-['Unbounded'] font-bold text-xl">Подписка «{reqPlan.name}»</h3>
                  </div>
                  <p className="text-white/45 text-sm mb-5">{fmtN(reqPlan.priceRub)} ₽/мес · {fmtN(reqPlan.starsLimit)} ★. Заполните пару полей — и мы откроем Telegram с готовым сообщением менеджеру.</p>

                  <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Имя или компания</label>
                  <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 mb-4">
                    <User size={15} className="text-white/30 shrink-0" />
                    <input value={reqName} onChange={(e) => setReqName(e.target.value)} placeholder="ООО «Ромашка» / Иван" className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/20" />
                  </div>

                  <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Контакт <span className="lowercase tracking-normal text-white/25">(телефон или @ник, необязательно)</span></label>
                  <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 mb-4">
                    <AtSign size={15} className="text-white/30 shrink-0" />
                    <input value={reqContact} onChange={(e) => setReqContact(e.target.value)} placeholder="@username или +7…" className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/20" />
                  </div>

                  <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Зачем нужна подписка</label>
                  <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
                    <MessageSquare size={15} className="text-white/30 shrink-0 mt-1" />
                    <textarea value={reqReason} onChange={(e) => setReqReason(e.target.value.slice(0, 500))} rows={3} placeholder="Например: магазин на WB, ~300 карточек в месяц, нужна команда из 3 человек…" className="flex-1 bg-transparent text-[14px] outline-none resize-none placeholder:text-white/20" />
                  </div>

                  <button onClick={submitRequest} disabled={busy === 'send'} className="mt-5 w-full py-3.5 rounded-xl font-['Unbounded'] font-bold flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: 'linear-gradient(135deg,#2AABEE,#229ED9)', color: '#fff' }}>
                    {busy === 'send' ? <Loader2 size={17} className="animate-spin" /> : <><Send size={16} /> Продолжить в Telegram</>}
                  </button>
                  <p className="text-center text-[11px] text-white/30 mt-3">В сообщении будет ваш ID {user?.publicId ? `(${user.publicId})` : ''} — менеджер найдёт аккаунт и активирует подписку.</p>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* подтверждение отмены */}
      {confirmCancel && (
        <div onClick={() => setConfirmCancel(false)} className="fixed inset-0 z-[3000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl border border-white/[0.1] bg-[#1f1f1f] p-6 text-center">
            <h3 className="font-['Unbounded'] font-bold text-lg mb-2">Отменить подписку?</h3>
            <p className="text-white/50 text-sm mb-5">Доступ и лимит сохранятся до {sub ? fmtD(sub.endsAt) : '—'}, после — спишется только личный баланс.</p>
            <div className="flex gap-2.5">
              <button onClick={() => setConfirmCancel(false)} className="flex-1 py-2.5 rounded-xl border border-white/10 text-sm text-white/70">Оставить</button>
              <button onClick={doCancel} className="flex-1 py-2.5 rounded-xl bg-[#EF4444] text-white text-sm font-semibold">Отменить</button>
            </div>
          </div>
        </div>
      )}

      <AppFooter />
      <StudioToast />
    </div>
  )
}
