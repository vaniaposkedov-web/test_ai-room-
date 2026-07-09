import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Menu, X, SquarePen, Plus, Send, Copy, Check, MoreVertical, Trash2, Pencil, ChevronDown, Star, ArrowLeft, Search } from 'lucide-react'
import { useStudio } from '@/workspace/studioStore'
import { useAuth, syncBalance } from '@/lib/auth'
import { fileToDataUrl } from '@/workspace/wizardKit'
import StudioToast from '@/workspace/StudioToast'
import {
  chatModels, chatList, chatCreate, chatGet, chatSend, chatDelete, chatSetModel, chatRename,
  type ChatModel, type ChatSummary, type ChatMessage,
} from '@/lib/chat'

const parseImgs = (s?: string | null): string[] => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : [] } catch { return [] } }

/* фирменная «искра» — 4-лучевая звезда в жёлто-оранжевом градиенте проекта.
   spin — индикатор загрузки (вращение + пульс), idle — лёгкое «дыхание» на приветствии. */
function Spark({ size = 44, spin = false, idle = false }: { size?: number; spin?: boolean; idle?: boolean }) {
  return (
    <motion.svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ transformOrigin: 'center' }}
      className="drop-shadow-[0_0_16px_rgba(245,200,0,0.35)]"
      animate={spin ? { rotate: 360, scale: [1, 0.78, 1] } : idle ? { scale: [1, 1.08, 1], rotate: [0, 6, 0, -6, 0] } : undefined}
      transition={spin
        ? { rotate: { duration: 1.1, repeat: Infinity, ease: 'linear' }, scale: { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } }
        : idle ? { duration: 4.5, repeat: Infinity, ease: 'easeInOut' } : undefined}
    >
      <defs><linearGradient id="airoom-spark" x1="2" y1="2" x2="22" y2="22"><stop stopColor="#FFE135" /><stop offset="1" stopColor="#FF7A00" /></linearGradient></defs>
      <path d="M12 0.5C12 6.85 6.85 12 0.5 12 6.85 12 12 17.15 12 23.5 12 17.15 17.15 12 23.5 12 17.15 12 12 6.85 12 0.5Z" fill="url(#airoom-spark)" />
    </motion.svg>
  )
}

export default function Chat() {
  const s = useStudio()
  const navigate = useNavigate()
  const user = useAuth((st) => st.user)
  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'друг'

  const [models, setModels] = useState<ChatModel[]>([])
  const [model, setModel] = useState('')
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [attached, setAttached] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [modelMenu, setModelMenu] = useState(false)
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { s.setTool('tool-11') }, []) // eslint-disable-line

  useEffect(() => {
    (async () => {
      try {
        const m = await chatModels(); setModels(m.models); setModel(m.default)
        const l = await chatList(); setChats(l.chats)
        if (l.chats.length) openChat(l.chats[0])
      } catch { /* токен/сеть */ }
    })() // eslint-disable-line
  }, []) // eslint-disable-line

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }) }, [messages, sending])

  const openChat = async (c: ChatSummary) => {
    setActiveId(c.id); setModel(c.model); setSidebarOpen(false); setMessages([])
    try { const d = await chatGet(c.id); setMessages(d.messages); setModel(d.chat.model) } catch { /* ignore */ }
  }

  const newChat = () => { setActiveId(null); setMessages([]); setSidebarOpen(false); setInput(''); setAttached([]) }

  const changeModel = async (id: string) => {
    setModel(id); setModelMenu(false)
    if (activeId) { try { await chatSetModel(activeId, id); setChats((p) => p.map((c) => c.id === activeId ? { ...c, model: id } : c)) } catch { /* ignore */ } }
  }

  const removeChat = async (id: number) => {
    setMenuFor(null)
    try { await chatDelete(id) } catch { /* ignore */ }
    setChats((p) => p.filter((c) => c.id !== id))
    if (activeId === id) { setActiveId(null); setMessages([]) }
  }
  const startRename = (c: ChatSummary) => { setMenuFor(null); setEditingId(c.id); setEditTitle(c.title) }
  const saveRename = async (id: number) => {
    const title = editTitle.trim() || 'Чат'; setEditingId(null)
    setChats((p) => p.map((c) => c.id === id ? { ...c, title } : c))
    try { await chatRename(id, title) } catch { /* ignore */ }
  }

  const pickFiles = (files: FileList | null) => {
    const arr = Array.from(files || []).slice(0, 4 - attached.length)
    arr.forEach((f) => fileToDataUrl(f, (u) => setAttached((p) => [...p, u].slice(0, 4))))
  }
  // вставка фото в поле чата (Ctrl+V) и перетаскивание — фото уходят во вложения, текст вставляется как обычно
  const onPasteChat = (e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData.items).filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean) as File[]
    if (imgs.length) { e.preventDefault(); const dt = new DataTransfer(); imgs.forEach((f) => dt.items.add(f)); pickFiles(dt.files) }
  }
  const [dropOver, setDropOver] = useState(false)
  const onDropChat = (e: React.DragEvent) => { e.preventDefault(); setDropOver(false); const imgs = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/')); if (imgs.length) { const dt = new DataTransfer(); imgs.forEach((f) => dt.items.add(f)); pickFiles(dt.files) } }

  const send = async () => {
    const text = input.trim()
    if ((!text && !attached.length) || sending) return
    if (s.balance + s.subLeft < 1) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    setSending(true)
    const imgs = attached
    setInput(''); setAttached([])
    let chatId = activeId
    try {
      if (!chatId) { const d = await chatCreate(model || models[0]?.id || ''); setChats((p) => [d.chat, ...p]); chatId = d.chat.id; setActiveId(d.chat.id) }
      setMessages((p) => [...p, { role: 'user', content: text, images: JSON.stringify(imgs), created_at: Date.now() }])
      const r = await chatSend(chatId!, text, imgs, model)
      setMessages((p) => [...p, r.message])
      syncBalance(r.balance)
      try { const l = await chatList(); setChats(l.chats) } catch { /* ignore */ }
    } catch (e) {
      s.setToast({ text: (e as Error).message || 'Не удалось отправить', icon: 'cpu' })
      setMessages((p) => p.filter((m) => !(m.role === 'user' && m.created_at && Date.now() - m.created_at < 60000 && m.content === text)))
      setInput(text); setAttached(imgs)
    } finally { setSending(false) }
  }

  const copy = (i: number, txt: string) => { navigator.clipboard?.writeText(txt); setCopied(i); setTimeout(() => setCopied(null), 1500) }
  const modelLabel = (id: string) => models.find((m) => m.id === id)?.label || id
  const shownChats = chats.filter((c) => !search.trim() || (c.title || '').toLowerCase().includes(search.trim().toLowerCase()))

  return (
    <div className="h-[100dvh] flex flex-col text-white font-['Onest'] relative overflow-hidden bg-[#161616]">
      {/* фирменное свечение снизу вместо синего градиента Gemini */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[45vh]" style={{ background: 'radial-gradient(ellipse 80% 100% at 50% 130%, rgba(245,200,0,0.10), transparent 70%)' }} />

      {/* ── верхняя панель ── */}
      <header className="relative z-20 flex items-center gap-1 sm:gap-2 px-2 sm:px-4 h-14 shrink-0">
        <button onClick={() => navigate('/app')} className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-2.5 sm:px-3 py-2 text-sm text-white/65 hover:border-[#F5C800]/40 hover:text-[#F5C800] transition-colors shrink-0"><ArrowLeft size={15} /> Назад</button>
        <button onClick={() => setSidebarOpen(true)} className="w-9 h-9 rounded-xl flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0" title="История чатов"><Menu size={19} /></button>

        {/* дропдаун выбора модели */}
        <div className="relative min-w-0">
          <button onClick={() => setModelMenu((v) => !v)} className="flex items-center gap-1 sm:gap-1.5 rounded-xl px-1.5 sm:px-2.5 py-1.5 hover:bg-white/[0.06] transition-colors min-w-0">
            <span className="font-['Unbounded'] font-semibold text-[13.5px] sm:text-[15px] truncate">{modelLabel(model) || 'Модель'}</span>
            <ChevronDown size={16} className={`text-white/45 shrink-0 transition-transform ${modelMenu ? 'rotate-180' : ''}`} />
          </button>
          {modelMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setModelMenu(false)} />
              <div className="absolute left-0 top-full mt-1 z-40 w-64 max-h-[60vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#242424] shadow-2xl p-1.5">
                <div className="px-2.5 py-1.5 text-[10px] uppercase tracking-wider text-white/35">Выберите нейросеть</div>
                {models.map((m) => (
                  <button key={m.id} onClick={() => changeModel(m.id)} className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/[0.06] transition-colors" style={{ color: m.id === model ? '#F5C800' : 'rgba(255,255,255,0.8)' }}>
                    <span className="flex-1 truncate">{m.label}</span>
                    {m.id === model && <Check size={15} className="shrink-0" />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <button onClick={() => navigate('/app/billing')} title="Пополнить баланс" className="flex items-center gap-1 rounded-xl bg-white/[0.04] border border-white/10 px-2.5 py-1.5 text-[13px] font-bold text-[#F5C800] tabular-nums hover:border-[#F5C800]/40 transition-colors">{s.balance} <Star size={12} fill="currentColor" /></button>
          <button onClick={newChat} title="Новый чат" className="w-9 h-9 rounded-xl flex items-center justify-center text-white/60 hover:text-[#F5C800] hover:bg-white/[0.06] transition-colors"><SquarePen size={18} /></button>
        </div>
      </header>

      {/* ── лента / приветствие ── */}
      <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto">
        {messages.length === 0 && !sending ? (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="h-full flex flex-col items-center justify-center text-center px-6">
            <Spark size={54} idle />
            <h1 className="font-['Unbounded'] font-bold text-[22px] sm:text-3xl mt-5"><span className="text-white/85">Что дальше, </span><span className="text-[#F5C800]">{firstName}?</span></h1>
            <p className="text-white/40 text-[13px] sm:text-sm mt-3 max-w-sm">Задайте вопрос или прикрепите фото. Модель — вверху, история — по кнопке меню. Оплата звёздами по токенам.</p>
          </motion.div>
        ) : (
          <div className="max-w-3xl mx-auto px-3 sm:px-5 py-6 space-y-4">
            {messages.map((m, i) => {
              const imgs = parseImgs(m.images); const mine = m.role === 'user'
              return (
                <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  {!mine && <div className="mr-2 sm:mr-2.5 mt-1 shrink-0"><Spark size={22} /></div>}
                  <div className={`max-w-[88%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-2.5 ${mine ? 'bg-[#F5C800] text-[#111]' : 'bg-[#242424] border border-white/[0.08] text-white/90'}`}>
                    {imgs.length > 0 && <div className="flex flex-wrap gap-2 mb-2">{imgs.map((u, k) => <img key={k} src={u} alt="" className="w-20 h-20 rounded-lg object-cover" />)}</div>}
                    {m.content && <div className="text-[14.5px] leading-relaxed whitespace-pre-wrap break-words">{m.content}</div>}
                    {!mine && (
                      <div className="flex items-center gap-3 mt-2 text-[11px] text-white/35">
                        <button onClick={() => copy(i, m.content)} className="flex items-center gap-1 hover:text-white transition-colors">{copied === i ? <><Check size={11} /> Скопировано</> : <><Copy size={11} /> Копировать</>}</button>
                        {typeof m.cost_stars === 'number' && m.cost_stars > 0 && <span>−{m.cost_stars} ★</span>}
                      </div>
                    )}
                  </div>
                </motion.div>
              )
            })}
            {sending && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start items-center gap-2.5">
                <Spark size={26} spin />
                <motion.span animate={{ opacity: [0.4, 0.85, 0.4] }} transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }} className="text-white/55 text-sm">Думает…</motion.span>
              </motion.div>
            )}
          </div>
        )}
      </div>

      {/* ── ввод (пилюля по центру) ── */}
      <div className="relative z-10 px-3 sm:px-5 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] shrink-0">
        <div className="max-w-3xl mx-auto">
          {attached.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2 px-1">
              {attached.map((u, i) => (
                <div key={i} className="relative w-14 h-14 rounded-lg overflow-hidden border border-white/10">
                  <img src={u} alt="" className="w-full h-full object-cover" />
                  <button onClick={() => setAttached((p) => p.filter((_, k) => k !== i))} className="absolute top-0.5 right-0.5 bg-black/60 rounded-full p-0.5"><X size={11} /></button>
                </div>
              ))}
            </div>
          )}
          <div onDragOver={(e) => { e.preventDefault(); setDropOver(true) }} onDragLeave={() => setDropOver(false)} onDrop={onDropChat}
            className={`flex items-end gap-2 rounded-[28px] border bg-[#242424] px-2.5 py-2 transition-colors shadow-xl ${dropOver ? 'border-[#F5C800]' : 'border-white/12 focus-within:border-[#F5C800]/40'}`}>
            <button onClick={() => fileRef.current?.click()} disabled={attached.length >= 4} className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-white/55 hover:text-[#F5C800] hover:bg-white/[0.06] disabled:opacity-30 transition-colors" title="Прикрепить фото"><Plus size={20} /></button>
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { pickFiles(e.target.files); e.target.value = '' }} />
            <textarea value={input} onChange={(e) => setInput(e.target.value)} onPaste={onPasteChat} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
              rows={1} placeholder="Спросите ИИ…" className="flex-1 bg-transparent resize-none outline-none text-[15px] py-2 max-h-40 placeholder:text-white/35" />
            <motion.button whileTap={{ scale: 0.9 }} onClick={send} disabled={sending || (!input.trim() && !attached.length)} className="shrink-0 w-9 h-9 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center disabled:opacity-30 transition-opacity"><Send size={16} /></motion.button>
          </div>
          <p className="text-[11px] text-white/25 mt-2 text-center">Enter — отправить · Shift+Enter — новая строка</p>
        </div>
      </div>

      {/* ── сайдбар-оверлей ── */}
      <AnimatePresence>
        {sidebarOpen && <motion.div key="bd" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-40 bg-black/60" />}
      </AnimatePresence>
      <aside className={`${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} transition-transform duration-300 fixed top-0 bottom-0 left-0 z-50 w-80 max-w-[85vw] bg-[#191919] border-r border-white/[0.08] flex flex-col`}>
        <div className="flex items-center justify-between px-4 h-14 shrink-0">
          <div className="flex items-center gap-2"><Spark size={22} /><span className="font-['Unbounded'] font-bold text-lg">AIROOM ИИ</span></div>
          <button onClick={() => setSidebarOpen(false)} className="w-8 h-8 rounded-lg flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={18} /></button>
        </div>

        <div className="px-3 space-y-2 shrink-0">
          <button onClick={newChat} className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-white/85 hover:bg-white/[0.06] transition-colors"><SquarePen size={17} className="text-[#F5C800]" /> Новый чат</button>
          <div className="flex items-center gap-2 rounded-xl bg-[#242424] border border-white/10 px-3 py-2">
            <Search size={15} className="text-white/35 shrink-0" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Поиск по чатам" className="flex-1 bg-transparent text-sm outline-none placeholder:text-white/30" />
          </div>
        </div>

        <div className="mt-3 px-3 text-[11px] uppercase tracking-wider text-white/35 shrink-0">Недавние</div>
        <div className="flex-1 overflow-y-auto px-2 py-1.5 [scrollbar-width:thin]">
          {shownChats.map((c) => (
            <div key={c.id} className="group relative flex items-center rounded-lg pr-1 transition-colors" style={{ background: activeId === c.id ? 'rgba(245,200,0,0.10)' : 'transparent' }}>
              {editingId === c.id ? (
                <input autoFocus value={editTitle} onChange={(e) => setEditTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveRename(c.id); if (e.key === 'Escape') setEditingId(null) }} onBlur={() => saveRename(c.id)}
                  className="flex-1 min-w-0 bg-[#2e2e2e] border border-[#F5C800]/50 rounded-md mx-1 my-1 px-2 py-1.5 text-[13px] outline-none" />
              ) : (
                <>
                  <button onClick={() => openChat(c)} className="flex-1 min-w-0 text-left px-2.5 py-2.5 text-[13px] truncate" style={{ color: activeId === c.id ? '#F5C800' : 'rgba(255,255,255,0.72)' }}>{c.title || 'Чат'}</button>
                  <button onClick={() => setMenuFor(menuFor === c.id ? null : c.id)} className="opacity-0 group-hover:opacity-100 text-white/40 hover:text-white p-1.5 rounded-md transition-all shrink-0"><MoreVertical size={15} /></button>
                </>
              )}
              {menuFor === c.id && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuFor(null)} />
                  <div className="absolute right-1 top-10 z-50 w-40 rounded-xl border border-white/10 bg-[#2a2a2a] shadow-2xl p-1">
                    <button onClick={() => startRename(c)} className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-white/80 hover:bg-white/[0.06] transition-colors"><Pencil size={14} /> Переименовать</button>
                    <button onClick={() => removeChat(c.id)} className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-[#EF4444] hover:bg-[#EF4444]/10 transition-colors"><Trash2 size={14} /> Удалить</button>
                  </div>
                </>
              )}
            </div>
          ))}
          {shownChats.length === 0 && <div className="text-[12px] text-white/30 text-center py-6">{search ? 'Ничего не найдено' : 'Чатов пока нет'}</div>}
        </div>

        <div className="shrink-0 border-t border-white/[0.06] p-3 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full bg-[#F5C800]/15 text-[#F5C800] flex items-center justify-center font-bold shrink-0">{(user?.name || user?.email || 'A')[0].toUpperCase()}</span>
          <div className="flex-1 min-w-0"><div className="text-[13px] truncate">{user?.name || 'Профиль'}</div><div className="text-[11px] text-white/40 tabular-nums">{s.balance} ★</div></div>
        </div>
      </aside>

      <StudioToast />
    </div>
  )
}
