import { useEffect, useState } from 'react'
import { Inbox, RefreshCw, Loader2, Check, Undo2, Phone, MessageSquare, Tag, Send, Ban, Reply, User } from 'lucide-react'
import { Card, SectionTitle, Stat, Pill, input } from '../ui'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'

interface Lead {
  id: number; name: string; contact: string; message: string; plan: string | null; status: string
  response?: string | null; responded_at?: number | null; user_id?: number | null
  user_public_id?: string | null; user_email?: string | null; user_name?: string | null; created_at: number
}
const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/* ссылка для связи по контакту заявки (формат «Сеть: значение») — чтобы админ писал в один клик */
function contactHref(contact: string): string | null {
  const i = contact.indexOf(':')
  const net = (i >= 0 ? contact.slice(0, i) : '').toLowerCase()
  const raw = (i >= 0 ? contact.slice(i + 1) : contact).trim()
  if (!raw) return null
  if (/^https?:\/\//.test(raw)) return raw
  if (/email/.test(net) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return `mailto:${raw}`
  if (/telegram|tg/.test(net)) return `https://t.me/${raw.replace(/^@/, '').replace(/^.*t\.me\//, '')}`
  if (/whatsapp|wa/.test(net)) return `https://wa.me/${raw.replace(/\D/g, '')}`
  if (/vk/.test(net)) return `https://vk.com/${raw.replace(/^@/, '')}`
  if (/instagram|inst/.test(net)) return `https://instagram.com/${raw.replace(/^@/, '')}`
  if (/телефон|phone/.test(net) || /^\+?\d[\d\s()-]{6,}$/.test(raw)) return `tel:${raw.replace(/[^\d+]/g, '')}`
  return null
}
const statusPill = (s: string) =>
  s === 'new' ? <Pill tone="green">новая</Pill>
    : s === 'answered' ? <Pill tone="yellow">отвечено</Pill>
      : s === 'declined' ? <Pill tone="red">отклонено</Pill>
        : <Pill tone="neutral">обработана</Pill>

export default function LeadsSection({ token, setToken }: { token: string; setToken: (t: string) => void }) {
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'all' | 'support' | 'new'>('all')
  const [openId, setOpenId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try {
      const res = await fetch(`${API}/admin/leads`, { headers: { 'X-Admin-Token': token } })
      if (!res.ok) throw new Error(res.status === 403 ? 'Неверный API-токен' : `HTTP ${res.status}`)
      setLeads((await res.json()).leads ?? [])
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const patch = async (id: number, body: Record<string, unknown>) => {
    try { await fetch(`${API}/admin/leads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify(body) }) } catch { /* вернём при перезагрузке */ }
  }
  const toggle = (l: Lead) => {
    const status = l.status === 'new' ? 'done' : 'new'
    setLeads((ls) => ls.map((x) => (x.id === l.id ? { ...x, status } : x)))
    patch(l.id, { status })
  }
  const respond = (l: Lead, status: 'answered' | 'declined') => {
    const response = draft.trim()
    if (status === 'answered' && !response) return
    setLeads((ls) => ls.map((x) => (x.id === l.id ? { ...x, status, response: response || x.response || null, responded_at: Date.now() } : x)))
    setOpenId(null); setDraft('')
    patch(l.id, { status, response })
  }

  const fresh = leads.filter((l) => l.status === 'new')
  const support = leads.filter((l) => l.plan === 'Поддержка')
  const shown = leads.filter((l) => filter === 'all' || (filter === 'support' && l.plan === 'Поддержка') || (filter === 'new' && l.status === 'new'))

  return (
    <div>
      <SectionTitle title="Заявки" desc="Обращения с лендинга и из поддержки. Контакт кликабельный — админ пишет пользователю сам; ответ/отказ виден пользователю в профиле." />

      <Card className="mb-5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="API-токен админки (ADMIN_TOKEN из .env сервера)" className={`${input} flex-1`} />
          <button onClick={load} disabled={!token || loading} className="flex items-center justify-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Обновить
          </button>
        </div>
        {error && <div className="mt-2 text-[12.5px] text-[#EF4444]">{error}</div>}
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <Stat icon={Inbox} label="Всего заявок" value={leads.length} accent />
        <Stat label="Новых" value={fresh.length} />
        <Stat icon={MessageSquare} label="Из поддержки" value={support.length} />
        <Stat label="Обработано" value={leads.length - fresh.length} />
      </div>

      <div className="flex gap-2 mb-3">
        {([['all', 'Все'], ['support', 'Поддержка'], ['new', 'Новые']] as const).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} className="px-3.5 py-2 rounded-lg border text-sm transition-colors" style={{ borderColor: filter === id ? '#F5C800' : 'rgba(255,255,255,0.1)', color: filter === id ? '#F5C800' : 'rgba(255,255,255,0.6)' }}>{label}</button>
        ))}
        <span className="ml-auto self-center text-[12px] text-white/35">{shown.length} заявок</span>
      </div>

      <div className="space-y-2.5">
        {shown.map((l) => {
          const isSupport = l.plan === 'Поддержка'
          const href = contactHref(l.contact)
          return (
            <Card key={l.id} className={l.status !== 'new' ? 'opacity-65' : ''}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{l.name || l.user_name || 'Без имени'}</span>
                    {l.plan && <Pill tone="yellow"><Tag size={10} /> {l.plan}</Pill>}
                    {statusPill(l.status)}
                    <span className="text-[11px] text-white/35">{fmt(l.created_at)}</span>
                  </div>
                  {isSupport && (l.user_public_id || l.user_email) && (
                    <div className="mt-1 flex items-center gap-1.5 text-[12px] text-white/40"><User size={11} /> {l.user_public_id ? `ID ${l.user_public_id}` : ''}{l.user_email ? `${l.user_public_id ? ' · ' : ''}${l.user_email}` : ''}</div>
                  )}
                  <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[#F5C800]">
                    <Phone size={12} className="shrink-0" />
                    {href ? <a href={href} target="_blank" rel="noreferrer" className="hover:underline break-all">{l.contact}</a> : <span className="break-all">{l.contact}</span>}
                  </div>
                  {l.message && <div className="mt-1.5 flex items-start gap-1.5 text-[13px] text-white/65 leading-relaxed whitespace-pre-line"><MessageSquare size={12} className="mt-1 shrink-0 text-white/30" /> {l.message}</div>}
                  {l.response && (
                    <div className="mt-2 rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed" style={{ borderColor: l.status === 'declined' ? 'rgba(239,68,68,0.25)' : 'rgba(245,200,0,0.25)', background: l.status === 'declined' ? 'rgba(239,68,68,0.06)' : 'rgba(245,200,0,0.06)' }}>
                      <span className="text-white/45">{l.status === 'declined' ? 'Причина отказа: ' : 'Ответ: '}</span><span className="text-white/80">{l.response}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-2 shrink-0">
                  {isSupport ? (
                    <button onClick={() => { setOpenId(openId === l.id ? null : l.id); setDraft(l.response || '') }} className="flex items-center gap-1.5 rounded-lg border border-[#F5C800]/30 text-[#F5C800] px-3 py-2 text-[12.5px] font-semibold hover:bg-[#F5C800]/[0.06] transition-colors"><Reply size={13} /> {l.status === 'new' ? 'Ответить' : 'Изменить'}</button>
                  ) : (
                    <button onClick={() => toggle(l)} className="flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[12.5px] transition-colors" style={{ borderColor: l.status === 'new' ? 'rgba(34,197,94,0.3)' : 'rgba(255,255,255,0.1)', color: l.status === 'new' ? '#22C55E' : 'rgba(255,255,255,0.5)' }}>
                      {l.status === 'new' ? <><Check size={13} /> Обработана</> : <><Undo2 size={13} /> Вернуть</>}
                    </button>
                  )}
                </div>
              </div>

              {openId === l.id && (
                <div className="mt-3 border-t border-white/[0.06] pt-3">
                  <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} placeholder="Ответ пользователю или причина отказа…" className={`${input} resize-y`} />
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button onClick={() => respond(l, 'answered')} disabled={!draft.trim()} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-3.5 py-2 text-[12.5px] disabled:opacity-40"><Send size={13} /> Отправить ответ</button>
                    <button onClick={() => respond(l, 'declined')} className="flex items-center gap-1.5 rounded-lg border border-[#EF4444]/30 text-[#EF4444] px-3.5 py-2 text-[12.5px] hover:bg-[#EF4444]/10 transition-colors"><Ban size={13} /> Отклонить</button>
                    <button onClick={() => { setOpenId(null); setDraft('') }} className="rounded-lg border border-white/10 text-white/55 px-3.5 py-2 text-[12.5px] hover:text-white transition-colors">Отмена</button>
                  </div>
                  <p className="text-[11px] text-white/30 mt-2">Текст увидит пользователь в профиле → «Обращения в поддержку». Написать в мессенджер/на почту нужно вручную по контакту выше.</p>
                </div>
              )}
            </Card>
          )
        })}
        {shown.length === 0 && !loading && <Card><div className="text-center text-sm text-white/30 py-6">{token ? 'Заявок нет' : 'Вставьте API-токен и нажмите «Обновить»'}</div></Card>}
      </div>
    </div>
  )
}
