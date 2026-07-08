import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Star, Wallet, BarChart3, Ban, CheckCircle2, Plus, Mail, Smartphone, Calendar, Image as ImageIcon, FileText, ChevronRight, ArrowLeft, Loader2, ShieldCheck, Bot, DatabaseBackup, Download } from 'lucide-react'
import { Card, SearchBox, SectionTitle, Pill, Stat, TokenBar } from '../ui'
import {
  adminUsers, adminUserDetail, adminTopup, adminSetStatus, adminUserChats, adminChatMessages,
  adminBackupInfo, adminDownloadBackup, type BackupInfo,
  fmtDate, fmtDateTime, fmtRub, userLabel,
  type SrvUser, type SrvPayment, type SrvOperation, type ChatStats, type AdminChatInfo, type AdminChatMsg,
} from '../api'

type Detail = 'payments' | 'generations' | 'chats' | 'metrika' | null

/* разбор JSON-массива data-URL вложений сообщения */
const parseImgs = (s?: string | null): string[] => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : [] } catch { return [] } }

export default function DatabaseSection({ token, setToken, rate, onOpenMetrika }: {
  token: string; setToken: (t: string) => void; rate: number; onOpenMetrika: (userId: number) => void
}) {
  const [users, setUsers] = useState<SrvUser[]>([])
  /* бэкапы: сводка размеров + скачивание базы (или базы с фото) на компьютер */
  const [bk, setBk] = useState<BackupInfo | null>(null)
  const [bkBusy, setBkBusy] = useState<'db' | 'full' | null>(null)
  const [bkMsg, setBkMsg] = useState('')
  const fmtMb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} МБ`
  const downloadBk = async (kind: 'db' | 'full') => {
    setBkBusy(kind); setBkMsg('')
    try { await adminDownloadBackup(token, kind); setBkMsg('Скачивание началось — файл в загрузках браузера') }
    catch (e) { setBkMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBkBusy(null) }
  }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')

  const [selId, setSelId] = useState<number | null>(null)
  const [detail, setDetail] = useState<Detail>(null)
  const [det, setDet] = useState<{ user: SrvUser; payments: SrvPayment[]; operations: SrvOperation[]; chatStats?: ChatStats } | null>(null)
  const [topUp, setTopUp] = useState(100)
  const [busy, setBusy] = useState(false)
  // чаты пользователя (модалка «Чаты ИИ»): список → переписка
  const [uChats, setUChats] = useState<AdminChatInfo[]>([])
  const [chatSel, setChatSel] = useState<AdminChatInfo | null>(null)
  const [chatMsgs, setChatMsgs] = useState<AdminChatMsg[]>([])

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setUsers((await adminUsers(token)).users) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load(); if (token) adminBackupInfo(token).then(setBk).catch(() => {}) }, [token]) // eslint-disable-line

  const openUser = async (id: number) => {
    setSelId(id); setDetail(null); setDet(null)
    try { setDet(await adminUserDetail(token, id)) } catch (e) { setError((e as Error).message) }
  }
  const close = () => { setSelId(null); setDetail(null); setDet(null); setChatSel(null); setUChats([]); setChatMsgs([]) }

  const openChatsDetail = async () => {
    setDetail('chats'); setChatSel(null); setUChats([]); setChatMsgs([])
    if (!selId) return
    try { setUChats((await adminUserChats(token, selId)).chats) } catch (e) { setError((e as Error).message) }
  }
  const openConvo = async (c: AdminChatInfo) => {
    setChatSel(c); setChatMsgs([])
    try { setChatMsgs((await adminChatMessages(token, c.id)).messages) } catch (e) { setError((e as Error).message) }
  }

  const doTopup = async () => {
    if (!selId || topUp <= 0) return
    setBusy(true)
    try { await adminTopup(token, selId, topUp); await openUser(selId); load() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const doToggle = async () => {
    if (!det) return
    const next = det.user.status === 'active' ? 'blocked' : 'active'
    setBusy(true)
    try { await adminSetStatus(token, det.user.id, next); await openUser(det.user.id); load() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const filtered = users.filter((u) => `${u.name} ${u.email ?? ''} ${u.phone ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const sel = det?.user ?? null

  return (
    <div>
      <SectionTitle title="База данных" desc="Реальные пользователи сервиса: профиль, история пополнений и генераций. Данные с сервера." right={<SearchBox value={q} onChange={setQ} placeholder="Имя, email, телефон…" />} />
      <TokenBar token={token} setToken={setToken} onLoad={load} loading={loading} error={error} />

      {/* ── Бекапы: скачать базу на компьютер ── */}
      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-1"><DatabaseBackup size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Бекапы</span></div>
        <p className="text-[12px] text-white/40 mb-3">Сервер сам делает копию базы каждый день в 03:30. Здесь можно скачать актуальную копию на компьютер — консистентный снимок живой базы.</p>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button onClick={() => downloadBk('db')} disabled={bkBusy !== null || !token}
            className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
            {bkBusy === 'db' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Скачать базу (.db.gz)
          </button>
          <button onClick={() => downloadBk('full')} disabled={bkBusy !== null || !token}
            className="flex items-center gap-1.5 rounded-lg border border-white/12 text-white/75 hover:border-[#F5C800]/40 hover:text-[#F5C800] font-semibold px-4 py-2.5 text-sm transition-colors disabled:opacity-40">
            {bkBusy === 'full' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} База + фото (.tar.gz)
          </button>
          {bk && <span className="text-[12px] text-white/40">база {fmtMb(bk.dbBytes)}{bk.mediaFiles ? ` · фото ${fmtMb(bk.mediaBytes)} (${bk.mediaFiles} шт)` : ''}</span>}
          {bkMsg && <span className={`text-[12px] ${bkMsg.startsWith('Ошибка') ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{bkMsg}</span>}
        </div>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <Stat icon={BarChart3} label="Пользователей" value={users.length} accent />
        <Stat icon={CheckCircle2} label="Активных" value={users.filter((u) => u.status === 'active').length} />
        <Stat icon={Star} label="Звёзд на балансах" value={users.reduce((s, u) => s + u.balance, 0).toLocaleString('ru-RU')} />
        <Stat icon={Ban} label="Заблокировано" value={users.filter((u) => u.status !== 'active').length} />
      </div>

      <Card className="!p-0 overflow-hidden">
        <div className="hidden sm:grid grid-cols-[1.6fr_1fr_0.9fr_0.8fr_0.6fr] gap-3 px-5 py-3 text-[11px] uppercase tracking-wider text-white/35 border-b border-white/[0.06]">
          <span>Пользователь</span><span>Регистрация</span><span>Баланс</span><span>Статус</span><span></span>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {filtered.map((u) => (
            <button key={u.id} onClick={() => openUser(u.id)} className="w-full grid grid-cols-2 sm:grid-cols-[1.6fr_1fr_0.9fr_0.8fr_0.6fr] gap-3 px-5 py-3.5 text-left hover:bg-white/[0.02] transition-colors items-center">
              <div className="min-w-0"><div className="text-sm font-medium truncate">{userLabel(u)}</div><div className="text-[12px] text-white/40 truncate">{u.email ?? (u.phone ? `+${u.phone}` : '—')}</div></div>
              <div className="hidden sm:block text-[13px] text-white/55">{fmtDate(u.created_at)}</div>
              <div className="flex items-center gap-1 text-sm font-semibold text-[#F5C800] tabular-nums justify-self-end sm:justify-self-auto">{u.balance} <Star size={12} fill="currentColor" /></div>
              <div className="hidden sm:block">{u.status === 'active' ? <Pill tone="green">активен</Pill> : <Pill tone="red">заблокирован</Pill>}</div>
              <span className="hidden sm:flex items-center justify-end text-[12px] text-white/30">Открыть <ChevronRight size={14} /></span>
            </button>
          ))}
          {filtered.length === 0 && <div className="px-5 py-8 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка…' : 'Пользователей нет') : 'Вставьте API-токен и нажмите «Загрузить»'}</div>}
        </div>
      </Card>

      {/* ── модалка пользователя ── */}
      <AnimatePresence>
        {sel && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} className="fixed inset-0 z-[3000] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6">
            <motion.div initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 40, opacity: 0, scale: 0.98 }} transition={{ type: 'spring', stiffness: 320, damping: 32 }} onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/[0.1] bg-[#1f1f1f] p-6">
              <div className="flex items-start justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center font-['Unbounded'] font-bold text-lg">{userLabel(sel)[0]?.toUpperCase()}</div>
                  <div className="min-w-0"><div className="font-semibold truncate">{userLabel(sel)}</div><div className="text-[12px] text-white/45 flex items-center gap-1">{sel.email ? <><Mail size={11} /> {sel.email}</> : sel.phone ? <><Smartphone size={11} /> +{sel.phone}</> : '—'}</div></div>
                </div>
                <button onClick={close} className="text-white/40 hover:text-white"><X size={20} /></button>
              </div>

              {!det ? <div className="py-10 flex justify-center"><Loader2 size={22} className="animate-spin text-[#F5C800]" /></div> : (
                <>
                  <div className="grid grid-cols-3 gap-2.5 mb-4 text-center">
                    <div className="rounded-xl bg-[#262626] border border-white/[0.06] p-3"><div className="text-[10px] uppercase text-white/35">Баланс ★</div><div className="font-['Unbounded'] font-bold text-[#F5C800]">{sel.balance}</div></div>
                    <div className="rounded-xl bg-[#262626] border border-white/[0.06] p-3"><div className="text-[10px] uppercase text-white/35">Генераций</div><div className="font-['Unbounded'] font-bold">{det.operations.length}</div></div>
                    <div className="rounded-xl bg-[#262626] border border-white/[0.06] p-3"><div className="text-[10px] uppercase text-white/35">Пополнений</div><div className="font-['Unbounded'] font-bold">{det.payments.length}</div></div>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[12px] text-white/55 mb-5">
                    <span className="inline-flex items-center gap-1"><Calendar size={12} className="text-white/30" /> {fmtDate(sel.created_at)}</span>
                    {sel.phone && <span className="inline-flex items-center gap-1"><Smartphone size={12} className="text-white/30" /> +{sel.phone}</span>}
                    {(sel.vk_id || sel.max_id) && <Pill tone="neutral">{sel.vk_id ? 'VK ID' : 'MAX'}</Pill>}
                    {sel.status === 'active' ? <Pill tone="green">активен</Pill> : <Pill tone="red">заблокирован</Pill>}
                  </div>

                  <div className="flex items-center gap-2 mb-3 flex-wrap">
                    <input type="number" value={topUp} onChange={(e) => setTopUp(Math.round(+e.target.value))} className="w-24 bg-[#2e2e2e] border border-white/10 rounded-lg px-2.5 py-2 text-sm outline-none focus:border-[#F5C800]/50" />
                    <button onClick={doTopup} disabled={busy} className="flex items-center gap-1.5 bg-[#F5C800] text-[#111] font-semibold text-sm px-3.5 py-2 rounded-lg disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Начислить ★ <span className="text-[11px] opacity-70">({fmtRub(Math.max(0, topUp) * rate)})</span></button>
                    <button onClick={doToggle} disabled={busy} className="ml-auto flex items-center gap-1.5 border text-sm px-3 py-2 rounded-lg disabled:opacity-50" style={{ borderColor: sel.status === 'active' ? 'rgba(239,68,68,0.3)' : 'rgba(34,197,94,0.3)', color: sel.status === 'active' ? '#EF4444' : '#22C55E' }}>{sel.status === 'active' ? <><Ban size={14} /> Блок</> : <><CheckCircle2 size={14} /> Разблок</>}</button>
                  </div>

                  <div className="text-[11px] uppercase tracking-wider text-white/35 mb-2 mt-5">Детальная сводка</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <DrillCard icon={Wallet} label="Пополнения" value={det.payments.length} onClick={() => setDetail('payments')} />
                    <DrillCard icon={ImageIcon} label="Генерации" value={det.operations.length} onClick={() => setDetail('generations')} />
                    <DrillCard icon={Bot} label="Чаты ИИ" value={det.chatStats?.chats ?? 0} onClick={openChatsDetail} />
                    <DrillCard icon={BarChart3} label="Метрика" value={`${det.operations.length} виз.`} onClick={() => setDetail('metrika')} />
                  </div>
                </>
              )}
            </motion.div>

            {/* ── вложенные модалки ── */}
            <AnimatePresence>
              {detail && det && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={(e) => { e.stopPropagation(); setDetail(null) }} className="fixed inset-0 z-[3100] bg-black/70 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-6">
                  <motion.div initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 40, opacity: 0, scale: 0.98 }} transition={{ type: 'spring', stiffness: 340, damping: 32 }} onClick={(e) => e.stopPropagation()}
                    className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/[0.1] bg-[#1f1f1f]">
                    <div className="sticky top-0 bg-[#1f1f1f]/95 backdrop-blur border-b border-white/[0.06] px-5 py-3.5 flex items-center justify-between">
                      <button onClick={() => { if (detail === 'chats' && chatSel) setChatSel(null); else setDetail(null) }} className="flex items-center gap-1.5 text-[13px] text-white/55 hover:text-white"><ArrowLeft size={16} /> {detail === 'chats' && chatSel ? 'Чаты' : userLabel(sel!)}</button>
                      <span className="font-semibold text-sm truncate max-w-[45%]">{detail === 'payments' ? 'Пополнения' : detail === 'generations' ? 'Генерации' : detail === 'chats' ? (chatSel ? chatSel.title || 'Переписка' : 'Чаты ИИ') : 'Метрика'}</span>
                      <button onClick={close} className="text-white/40 hover:text-white"><X size={18} /></button>
                    </div>
                    <div className="p-5">
                      {detail === 'payments' && (
                        <div className="space-y-1.5">
                          {det.payments.map((p) => (
                            <div key={p.id} className="flex items-center justify-between rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2.5 text-[13px]">
                              <span className="text-white/55">{fmtDateTime(p.created_at)}</span>
                              <span className="flex items-center gap-2"><span className="text-[#F5C800] font-semibold">+{p.stars}★</span><span className="text-white/40">{fmtRub(p.rub)}</span><Pill tone={p.status === 'Успешно' ? 'green' : p.status === 'Ожидание' ? 'yellow' : 'red'}>{p.method}</Pill></span>
                            </div>
                          ))}
                          {det.payments.length === 0 && <div className="text-[12px] text-white/30">Пополнений нет.</div>}
                        </div>
                      )}
                      {detail === 'generations' && (
                        <div className="space-y-1.5">
                          {det.operations.map((o) => (
                            <div key={o.id} className="flex items-center gap-3 rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2.5 text-[13px]">
                              <span className="w-9 h-9 rounded-md bg-[#F5C800]/10 shrink-0 flex items-center justify-center">{o.kind === 'image' ? <ImageIcon size={15} className="text-[#F5C800]" /> : <FileText size={15} className="text-[#F5C800]" />}</span>
                              <div className="flex-1 min-w-0"><div className="truncate">{o.tool_name}</div><div className="text-[11px] text-white/35">{fmtDateTime(o.created_at)}</div></div>
                              <span className="text-white/40 text-[12px]">−{o.cost}★</span>
                              {o.status !== 'Успешно' && <Pill tone="red">ошибка</Pill>}
                            </div>
                          ))}
                          {det.operations.length === 0 && <div className="text-[12px] text-white/30">Генераций нет.</div>}
                        </div>
                      )}
                      {detail === 'chats' && !chatSel && (
                        <div className="space-y-2">
                          {uChats.map((c) => (
                            <button key={c.id} onClick={() => openConvo(c)} className="w-full flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#262626] hover:border-[#F5C800]/30 px-3.5 py-3 text-left transition-colors">
                              <Bot size={15} className="text-[#F5C800] shrink-0" />
                              <div className="flex-1 min-w-0">
                                <div className="text-[13px] truncate">{c.title || 'Чат'}</div>
                                <div className="text-[11px] text-white/40 truncate">{c.model} · {fmtDateTime(c.updated_at)}</div>
                              </div>
                              <div className="shrink-0 text-right">
                                <div className="text-[11.5px] text-white/55 tabular-nums">{c.messages} сообщ.</div>
                                <div className="text-[11px] text-[#F5C800] tabular-nums">−{c.stars} ★</div>
                              </div>
                              <ChevronRight size={14} className="text-white/25 shrink-0" />
                            </button>
                          ))}
                          {uChats.length === 0 && <div className="text-[12px] text-white/30">Чатов нет.</div>}
                        </div>
                      )}
                      {detail === 'chats' && chatSel && (
                        <div className="space-y-2.5">
                          {chatMsgs.map((m) => {
                            const imgs = parseImgs(m.images); const mine = m.role === 'user'
                            return (
                              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${mine ? 'bg-[#F5C800]/90 text-[#111]' : 'bg-[#262626] border border-white/[0.08] text-white/85'}`}>
                                  {imgs.length > 0 && <div className="flex flex-wrap gap-1.5 mb-1.5">{imgs.map((u, k) => <img key={k} src={u} alt="" className="w-16 h-16 rounded-lg object-cover" />)}</div>}
                                  {m.content && <div className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">{m.content}</div>}
                                  <div className={`mt-1 text-[10.5px] ${mine ? 'text-[#111]/50' : 'text-white/30'}`}>{fmtDateTime(m.created_at)}{!mine && m.cost_stars ? ` · −${m.cost_stars} ★` : ''}</div>
                                </div>
                              </div>
                            )
                          })}
                          {chatMsgs.length === 0 && <div className="text-[12px] text-white/30 text-center py-4">Загрузка переписки…</div>}
                        </div>
                      )}
                      {detail === 'metrika' && (
                        <div>
                          <div className="grid grid-cols-2 gap-2.5 mb-4">
                            <Stat icon={ShieldCheck} label="Вход через" value={<span className="text-base">{sel.vk_id ? 'VK ID' : sel.max_id ? 'MAX' : 'Почта'}</span>} />
                            <Stat icon={BarChart3} label="Генераций" value={det.operations.length} accent />
                            <Stat icon={Wallet} label="Пополнений" value={det.payments.length} />
                            <Stat icon={Calendar} label="Последний вход" value={<span className="text-base">{sel.last_login_at ? fmtDate(sel.last_login_at) : '—'}</span>} />
                          </div>
                          <button onClick={() => { onOpenMetrika(sel.id); close() }} className="w-full flex items-center justify-center gap-2 border border-white/10 text-white/75 text-sm py-2.5 rounded-lg hover:border-[#F5C800]/40 hover:text-[#F5C800]"><BarChart3 size={14} /> Открыть полный раздел метрики</button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function DrillCard({ icon: Icon, label, value, onClick }: { icon: typeof Wallet; label: string; value: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="group rounded-xl bg-[#262626] border border-white/[0.07] hover:border-[#F5C800]/40 p-3.5 text-left transition-colors">
      <div className="flex items-center justify-between mb-1.5"><Icon size={16} className="text-[#F5C800]" /><ChevronRight size={15} className="text-white/25 group-hover:text-white/60 transition-colors" /></div>
      <div className="font-['Unbounded'] font-bold text-lg leading-none">{value}</div>
      <div className="text-[12px] text-white/45 mt-1">{label}</div>
    </button>
  )
}
