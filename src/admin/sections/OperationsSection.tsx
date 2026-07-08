import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, XCircle, Star, ListChecks, X as XIcon, Bot, MessageSquare, ChevronRight, ArrowLeft, Users, Image as ImageIcon } from 'lucide-react'
import { Card, SectionTitle, Stat, SearchBox, TokenBar } from '../ui'
import {
  adminOperations, adminOperationMedia, adminChatUsers, adminUserChats, adminChatMessages, fmtDateTimeFull, fmtDateTime,
  type SrvOperation, type ChatUserSummary, type AdminChatInfo, type AdminChatMsg,
} from '../api'
import { TOOLS } from '@/workspace/tools'

/* media: фото операции грузятся отдельным запросом при открытии модалки (в списке — только флаги) */
type Modal = { kind: 'prompt' | 'params' | 'media'; op: SrvOperation; srcs?: string[]; result?: string | null; mediaLoading?: boolean } | null

/* безопасный разбор JSON-массива data-URL исходников */
function parseImgs(s?: string | null): string[] {
  if (!s) return []
  try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : [] } catch { return [] }
}
function prettyParams(s?: string | null): string {
  if (!s) return '—'
  try { return JSON.stringify(JSON.parse(s), null, 2) } catch { return s }
}

/* кнопка «есть фото»: сами картинки в списке не приходят — грузятся по клику */
function MediaBtn({ count, green, onClick }: { count?: number; green?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} title="Открыть фото" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[12px] transition-colors hover:bg-white/[0.04]"
      style={{ borderColor: green ? 'rgba(34,197,94,0.5)' : 'rgba(255,255,255,0.15)', color: green ? '#22C55E' : 'rgba(255,255,255,0.65)' }}>
      <ImageIcon size={13} /> {count && count > 1 ? `×${count}` : 'фото'}
    </button>
  )
}

function MiniBtn({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="px-3 py-1.5 rounded-lg border text-[12px] transition-colors disabled:opacity-30 disabled:cursor-not-allowed" style={{ borderColor: 'rgba(56,189,248,0.5)', color: '#38bdf8' }}>{children}</button>
  )
}

export default function OperationsSection({ token, setToken }: { token: string; setToken: (t: string) => void }) {
  const [view, setView] = useState<'gens' | 'chats'>('gens')
  const [ops, setOps] = useState<SrvOperation[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [tool, setTool] = useState('all')
  const [status, setStatus] = useState<'all' | 'ok' | 'err'>('all')
  const [limit, setLimit] = useState(50)
  const [modal, setModal] = useState<Modal>(null)

  // просмотр переписок «Чата с ИИ»: пользователи → чаты → сообщения
  const [chatUsers, setChatUsers] = useState<ChatUserSummary[]>([])
  const [cuSel, setCuSel] = useState<ChatUserSummary | null>(null)
  const [cuChats, setCuChats] = useState<AdminChatInfo[]>([])
  const [chatSel, setChatSel] = useState<AdminChatInfo | null>(null)
  const [chatMsgs, setChatMsgs] = useState<AdminChatMsg[]>([])

  const load = async (lim = limit) => {
    if (!token) return
    setLoading(true); setError('')
    try { const r = await adminOperations(token, lim); setOps(r.operations); setTotal(r.total) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }

  /* фото операции: модалка открывается сразу, base64 дозагружается отдельным запросом */
  const openMedia = async (op: SrvOperation) => {
    setModal({ kind: 'media', op, mediaLoading: true })
    try {
      const m = await adminOperationMedia(token, op.id)
      setModal((cur) => cur && cur.kind === 'media' && cur.op.id === op.id
        ? { kind: 'media', op, srcs: parseImgs(m.src_images), result: m.result_image, mediaLoading: false }
        : cur)
    } catch {
      setModal((cur) => cur && cur.kind === 'media' && cur.op.id === op.id ? { ...cur, mediaLoading: false } : cur)
    }
  }
  useEffect(() => { load(50) }, [token]) // eslint-disable-line

  const loadChatUsers = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setChatUsers((await adminChatUsers(token)).users) } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { if (view === 'chats') loadChatUsers() }, [view, token]) // eslint-disable-line

  const openChatUser = async (u: ChatUserSummary) => {
    setCuSel(u); setChatSel(null); setCuChats([]); setChatMsgs([])
    try { setCuChats((await adminUserChats(token, u.user_id)).chats) } catch (e) { setError((e as Error).message) }
  }
  const openConvo = async (c: AdminChatInfo) => {
    setChatSel(c); setChatMsgs([])
    try { setChatMsgs((await adminChatMessages(token, c.id)).messages) } catch (e) { setError((e as Error).message) }
  }

  const filtered = useMemo(() => ops.filter((o) => {
    if (tool !== 'all' && o.tool_id !== tool) return false
    if (status === 'ok' && o.status !== 'Успешно') return false
    if (status === 'err' && o.status === 'Успешно') return false
    if (q && !`${o.tool_name} ${o.pid ?? ''} ${o.user_public_id ?? ''} ${o.user_name ?? ''} ${o.user_email ?? ''}`.toLowerCase().includes(q.toLowerCase())) return false
    return true
  }), [ops, tool, status, q])

  const shownChatUsers = useMemo(() => chatUsers.filter((u) =>
    !q.trim() || `${u.user_name ?? ''} ${u.user_email ?? ''} ${u.user_public_id ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [chatUsers, q])

  const showMore = () => { const l = limit + 50; setLimit(l); load(l) }
  const chatUserLabel = (u: ChatUserSummary) => u.user_name || u.user_email || (u.user_public_id ? `ID ${u.user_public_id}` : `#${u.user_id}`)

  return (
    <div>
      <SectionTitle title="Операции" desc="Генерации всех пользователей (без сообщений чата) и отдельный просмотр переписок «Чата с ИИ» по пользователям." right={<SearchBox value={q} onChange={setQ} placeholder={view === 'gens' ? 'PID, User ID, инструмент…' : 'Имя, почта, User ID…'} />} />
      <TokenBar token={token} setToken={setToken} onLoad={() => (view === 'gens' ? load() : loadChatUsers())} loading={loading} error={error} />

      {/* переключатель: генерации / переписки чата */}
      <div className="flex gap-2 mb-5">
        {([['gens', 'Генерации', ImageIcon], ['chats', 'Чаты ИИ', Bot]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setView(id)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors" style={{ borderColor: view === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: view === id ? '#F5C800' : 'rgba(255,255,255,0.6)', background: view === id ? 'rgba(245,200,0,0.06)' : 'transparent' }}><Icon size={15} /> {label}</button>
        ))}
      </div>

      {view === 'gens' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <Stat icon={ListChecks} label="Всего генераций" value={total.toLocaleString('ru-RU')} accent />
            <Stat icon={CheckCircle2} label="Успешно (загружено)" value={ops.filter((o) => o.status === 'Успешно').length} />
            <Stat icon={XCircle} label="Ошибок (загружено)" value={ops.filter((o) => o.status !== 'Успешно').length} />
            <Stat icon={Star} label="Списано ★ (загружено)" value={ops.reduce((s, o) => s + o.cost, 0).toLocaleString('ru-RU')} />
          </div>

          <div className="flex flex-wrap gap-2 mb-3">
            <select value={tool} onChange={(e) => setTool(e.target.value)} className="bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#F5C800]/50">
              <option value="all">Все инструменты</option>
              {TOOLS.filter((t) => t.id !== 'tool-11').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            {([['all', 'Все'], ['ok', 'Успешные'], ['err', 'Ошибки']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setStatus(id)} className="px-3.5 py-2 rounded-lg border text-sm transition-colors" style={{ borderColor: status === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: status === id ? '#F5C800' : 'rgba(255,255,255,0.6)' }}>{label}</button>
            ))}
            <span className="ml-auto self-center text-[12px] text-white/35">показано {filtered.length} из {total}</span>
          </div>

          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[920px]">
                <thead>
                  <tr className="text-left text-[12px] uppercase tracking-wider text-white/45 border-b border-white/[0.08]">
                    <th className="px-4 py-3 font-semibold">PID</th>
                    <th className="px-4 py-3 font-semibold">User ID</th>
                    <th className="px-4 py-3 font-semibold">Категория</th>
                    <th className="px-4 py-3 font-semibold">До (Исходники)</th>
                    <th className="px-4 py-3 font-semibold">После (Результат)</th>
                    <th className="px-4 py-3 font-semibold">Промпт</th>
                    <th className="px-4 py-3 font-semibold">Параметры</th>
                    <th className="px-4 py-3 font-semibold">Дата</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filtered.map((o) => {
                    return (
                      <tr key={o.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3 whitespace-nowrap font-medium text-[#EC4899]">{o.pid || `#${o.id}`}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button onClick={() => setQ(o.user_public_id || '')} className="text-[#38bdf8] underline underline-offset-2 hover:text-[#7dd3fc]" title={o.user_name || o.user_email || ''}>{o.user_public_id || o.user_id}</button>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-white/75">{o.tool_name || o.tool_id}</td>
                        <td className="px-4 py-3">
                          {o.has_src ? <MediaBtn onClick={() => openMedia(o)} /> : <span className="text-white/25">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          {o.has_result ? <MediaBtn green onClick={() => openMedia(o)} /> : <span className="text-white/25">—</span>}
                        </td>
                        <td className="px-4 py-3"><MiniBtn onClick={() => setModal({ kind: 'prompt', op: o })} disabled={!o.prompt}>Промпт</MiniBtn></td>
                        <td className="px-4 py-3"><MiniBtn onClick={() => setModal({ kind: 'params', op: o })} disabled={!o.params}>Параметры</MiniBtn></td>
                        <td className="px-4 py-3 whitespace-nowrap text-white/55 tabular-nums">{fmtDateTimeFull(o.created_at)}</td>
                      </tr>
                    )
                  })}
                  {filtered.length === 0 && (
                    <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка…' : 'Операций не найдено') : 'Вставьте API-токен и нажмите «Загрузить»'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {ops.length < total && <button onClick={showMore} disabled={loading} className="w-full py-3 text-[13px] text-white/55 hover:text-white border-t border-white/[0.06] disabled:opacity-40">{loading ? 'Загрузка…' : `Показать ещё (${total - ops.length})`}</button>}
          </Card>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <Stat icon={Users} label="Пользователей с чатами" value={chatUsers.length} accent />
            <Stat icon={Bot} label="Всего чатов" value={chatUsers.reduce((s, u) => s + u.chats, 0)} />
            <Stat icon={MessageSquare} label="Сообщений" value={chatUsers.reduce((s, u) => s + u.messages, 0).toLocaleString('ru-RU')} />
            <Stat icon={Star} label="Списано ★" value={chatUsers.reduce((s, u) => s + u.stars, 0).toLocaleString('ru-RU')} />
          </div>

          <Card className="!p-0 overflow-hidden">
            <div className="hidden sm:grid grid-cols-[1.6fr_1fr_0.6fr_0.8fr_0.7fr_1fr_0.5fr] gap-3 px-5 py-3 text-[11px] uppercase tracking-wider text-white/35 border-b border-white/[0.06]">
              <span>Пользователь</span><span>User ID</span><span>Чатов</span><span>Сообщений</span><span>Списано</span><span>Активность</span><span></span>
            </div>
            <div className="divide-y divide-white/[0.05]">
              {shownChatUsers.map((u) => (
                <button key={u.user_id} onClick={() => openChatUser(u)} className="w-full grid grid-cols-2 sm:grid-cols-[1.6fr_1fr_0.6fr_0.8fr_0.7fr_1fr_0.5fr] gap-3 px-5 py-3.5 text-left hover:bg-white/[0.02] transition-colors items-center">
                  <div className="min-w-0"><div className="text-sm font-medium truncate">{u.user_name || 'Без имени'}</div><div className="text-[12px] text-white/40 truncate">{u.user_email || '—'}</div></div>
                  <div className="hidden sm:block text-[13px] text-[#38bdf8] tabular-nums">{u.user_public_id || u.user_id}</div>
                  <div className="hidden sm:block text-[13px] tabular-nums">{u.chats}</div>
                  <div className="text-[13px] tabular-nums justify-self-end sm:justify-self-auto">{u.messages}</div>
                  <div className="hidden sm:flex items-center gap-1 text-[13px] text-[#F5C800] tabular-nums">{u.stars} <Star size={11} fill="currentColor" /></div>
                  <div className="hidden sm:block text-[12px] text-white/45">{u.last_at ? fmtDateTime(u.last_at) : '—'}</div>
                  <span className="hidden sm:flex items-center justify-end text-[12px] text-white/30">Открыть <ChevronRight size={14} /></span>
                </button>
              ))}
              {shownChatUsers.length === 0 && <div className="px-5 py-10 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка…' : 'Переписок пока нет') : 'Вставьте API-токен и нажмите «Загрузить»'}</div>}
            </div>
          </Card>
        </>
      )}

      {/* ── карточка пользователя: чаты → переписка ── */}
      {cuSel && (
        <div onClick={() => setCuSel(null)} className="fixed inset-0 z-[3000] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-white/[0.1] bg-[#1f1f1f] overflow-hidden">
            <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-white/[0.06]">
              {chatSel
                ? <button onClick={() => setChatSel(null)} className="flex items-center gap-1.5 text-[13px] text-white/55 hover:text-white"><ArrowLeft size={16} /> Чаты</button>
                : <div className="flex items-center gap-2.5 min-w-0"><span className="w-9 h-9 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center font-bold shrink-0">{chatUserLabel(cuSel)[0]?.toUpperCase()}</span><div className="min-w-0"><div className="text-sm font-semibold truncate">{chatUserLabel(cuSel)}</div><div className="text-[11.5px] text-white/40 truncate">{cuSel.user_public_id ? `ID ${cuSel.user_public_id}` : ''}{cuSel.user_email ? ` · ${cuSel.user_email}` : ''}</div></div></div>}
              <div className="ml-auto flex items-center gap-2 shrink-0">
                {chatSel && <span className="text-[12px] text-white/40 truncate max-w-[200px] hidden sm:block">{chatSel.title}</span>}
                <button onClick={() => setCuSel(null)} className="text-white/40 hover:text-white"><XIcon size={19} /></button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 [scrollbar-width:thin]">
              {!chatSel ? (
                <div className="space-y-2">
                  {cuChats.map((c) => (
                    <button key={c.id} onClick={() => openConvo(c)} className="w-full flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#262626] hover:border-[#F5C800]/30 px-4 py-3 text-left transition-colors">
                      <Bot size={16} className="text-[#F5C800] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13.5px] truncate">{c.title || 'Чат'}</div>
                        <div className="text-[11.5px] text-white/40 truncate">{c.model} · {fmtDateTime(c.updated_at)}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[12px] text-white/55 tabular-nums">{c.messages} сообщ.</div>
                        <div className="text-[11.5px] text-[#F5C800] tabular-nums">−{c.stars} ★</div>
                      </div>
                      <ChevronRight size={15} className="text-white/25 shrink-0" />
                    </button>
                  ))}
                  {cuChats.length === 0 && <div className="text-center text-sm text-white/30 py-8">Загрузка чатов…</div>}
                </div>
              ) : (
                <div className="space-y-3">
                  {chatMsgs.map((m) => {
                    const imgs = parseImgs(m.images); const mine = m.role === 'user'
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${mine ? 'bg-[#F5C800]/90 text-[#111]' : 'bg-[#262626] border border-white/[0.08] text-white/85'}`}>
                          {imgs.length > 0 && <div className="flex flex-wrap gap-1.5 mb-1.5">{imgs.map((u, k) => <img key={k} src={u} alt="" className="w-16 h-16 rounded-lg object-cover" />)}</div>}
                          {m.content && <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">{m.content}</div>}
                          <div className={`mt-1 text-[10.5px] ${mine ? 'text-[#111]/50' : 'text-white/30'}`}>{fmtDateTime(m.created_at)}{!mine && m.cost_stars ? ` · −${m.cost_stars} ★` : ''}{!mine && m.tokens ? ` · ${m.tokens} ток.` : ''}</div>
                        </div>
                      </div>
                    )
                  })}
                  {chatMsgs.length === 0 && <div className="text-center text-sm text-white/30 py-8">Загрузка переписки…</div>}
                </div>
              )}
            </div>
            {!chatSel && cuChats.length > 0 && <div className="shrink-0 px-5 py-2.5 border-t border-white/[0.06] text-[11.5px] text-white/35">Нажмите на чат, чтобы открыть полную переписку.</div>}
          </div>
        </div>
      )}

      {/* модалка: промпт / параметры / просмотр изображения */}
      {modal && (
        <div onClick={() => setModal(null)} className="fixed inset-0 z-[4500] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="relative max-w-2xl w-full max-h-[85vh] overflow-auto rounded-2xl border border-white/10 bg-[#1f1f1f] p-5">
            <button onClick={() => setModal(null)} className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70"><XIcon size={16} /></button>
            <div className="text-[12px] uppercase tracking-wider text-white/45 mb-3">{modal.kind === 'prompt' ? 'Промпт' : modal.kind === 'params' ? 'Параметры' : 'Фото операции'} · {modal.op.pid || `#${modal.op.id}`}</div>
            {modal.kind === 'media' && (
              modal.mediaLoading ? (
                <div className="flex items-center justify-center gap-2 py-14 text-white/45 text-sm"><span className="w-4 h-4 border-2 border-white/20 border-t-[#F5C800] rounded-full animate-spin" /> Загружаем фото…</div>
              ) : (
                <div className="space-y-4">
                  {modal.srcs && modal.srcs.length > 0 && (
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-white/40 mb-2">До (исходники)</div>
                      <div className="grid grid-cols-2 gap-2">{modal.srcs.map((s, i) => <img key={i} src={s} alt="" className="w-full rounded-xl border border-white/10" />)}</div>
                    </div>
                  )}
                  {modal.result && (
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-[#22C55E]/80 mb-2">После (результат)</div>
                      <img src={modal.result} alt="" className="w-full rounded-xl border border-[#22C55E]/30" />
                    </div>
                  )}
                  {!modal.srcs?.length && !modal.result && <div className="text-center text-sm text-white/35 py-8">Фото не сохранились</div>}
                </div>
              )
            )}
            {modal.kind === 'prompt' && <pre className="whitespace-pre-wrap break-words text-[13px] text-white/80 leading-relaxed font-['Onest']">{modal.op.prompt || '—'}</pre>}
            {modal.kind === 'params' && <pre className="whitespace-pre-wrap break-words text-[13px] text-white/80 leading-relaxed">{prettyParams(modal.op.params)}</pre>}
          </div>
        </div>
      )}
    </div>
  )
}
