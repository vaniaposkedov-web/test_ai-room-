import { useEffect, useState } from 'react'
import { RefreshCw, Loader2, ChevronDown, Copy, Check, Eye, FileText, Image as ImageIcon, ArrowDown, ArrowUp } from 'lucide-react'
import { Card, SectionTitle, Pill, input } from '../ui'
import { adminPromptTrace, type PromptTraceRow } from '../api'
import { TOOLS, getTool } from '@/workspace/tools'

/* ── Ход промтов: что реально ушло нейросети и что вернулось — по каждому запросу ──
   Временная отладочная витрина: сервер хранит последние 1000 вызовов (prompt_trace). */

const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const userLabel = (r: PromptTraceRow) => r.user_name || r.user_email || (r.user_public_id ? `ID ${r.user_public_id}` : r.user_id ? `#${r.user_id}` : '—')

/* блок текста запроса/ответа с копированием */
function TraceBlock({ label, icon: Icon, text, tone }: { label: string; icon: typeof FileText; text: string; tone: 'in' | 'out' }) {
  const [done, setDone] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400) }
  return (
    <div className={`rounded-xl border p-3.5 ${tone === 'out' ? 'border-[#F5C800]/25 bg-[#F5C800]/[0.04]' : 'border-white/[0.08] bg-[#1c1c1c]'}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${tone === 'out' ? 'text-[#F5C800]' : 'text-white/55'}`}><Icon size={12} /> {label}</span>
        <button onClick={copy} className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[10.5px] text-white/50 hover:text-white hover:border-white/25 transition-colors">
          {done ? <Check size={11} className="text-[#22C55E]" /> : <Copy size={11} />} Копировать
        </button>
      </div>
      <pre className="text-[12px] text-white/80 leading-relaxed whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-['Onest']">{text || '—'}</pre>
    </div>
  )
}

const POLL_MS = 7000 // авто-обновление витрины

export default function PromptTraceSection({ token }: { token: string }) {
  const [tool, setTool] = useState('')
  const [rows, setRows] = useState<PromptTraceRow[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [auto, setAuto] = useState(true)

  const load = async (t = tool, silent = false) => {
    if (!token) { setErr('Нет админ-токена — войдите заново'); return }
    if (!silent) setLoading(true)
    setErr('')
    try { setRows((await adminPromptTrace(token, t || undefined)).rows) }
    catch (e) { setErr((e as Error).message) }
    finally { if (!silent) setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line
  /* авто-обновление: тихий опрос каждые 7 с (без спиннера, раскрытая запись не сбрасывается);
     пауза, когда вкладка браузера неактивна */
  useEffect(() => {
    if (!auto || !token) return
    const iv = window.setInterval(() => { if (!document.hidden) load(tool, true) }, POLL_MS)
    return () => window.clearInterval(iv)
  }, [auto, tool, token]) // eslint-disable-line

  return (
    <div>
      <SectionTitle title="Ход промтов" desc="Что реально уходит нейросети и что она возвращает — по каждому запросу. Витрина хранит последние 1000 вызовов." />

      <Card>
        <div className="flex items-center gap-2.5 flex-wrap mb-4">
          <select value={tool} onChange={(e) => { setTool(e.target.value); setOpen(null); load(e.target.value) }} className={`${input} !w-auto min-w-[220px]`}>
            <option value="">Все категории</option>
            {TOOLS.filter((t) => t.id !== 'tool-11').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button onClick={() => load()} className="flex items-center gap-1.5 rounded-lg border border-white/10 text-white/60 px-3 py-2.5 text-[12.5px] hover:border-white/25 transition-colors">
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Обновить
          </button>
          <button onClick={() => setAuto((v) => !v)} title="Автообновление каждые 7 секунд"
            className="flex items-center gap-1.5 rounded-lg border px-3 py-2.5 text-[12.5px] transition-colors"
            style={{ borderColor: auto ? 'rgba(245,200,0,0.4)' : 'rgba(255,255,255,0.1)', color: auto ? '#F5C800' : 'rgba(255,255,255,0.6)', background: auto ? 'rgba(245,200,0,0.07)' : 'transparent' }}>
            <span className={`w-1.5 h-1.5 rounded-full ${auto ? 'bg-[#22C55E] animate-pulse' : 'bg-white/30'}`} /> Авто
          </button>
          <span className="text-[12px] text-white/40">{rows.length} запросов</span>
          {err && <span className="text-[12px] text-[#EF4444]">{err}</span>}
        </div>

        {rows.length === 0 && !loading ? (
          <div className="text-[13px] text-white/35 text-center py-10">Записей пока нет — запустите любую генерацию, и её ход появится здесь.</div>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => {
              const isOpen = open === r.id
              const toolName = /^tool-/.test(r.tool_id) ? getTool(r.tool_id).name : r.tool_id
              return (
                <div key={r.id} className="rounded-xl border border-white/[0.08] bg-[#242424] overflow-hidden">
                  <button onClick={() => setOpen(isOpen ? null : r.id)} className="w-full flex items-center gap-2.5 px-3.5 py-3 text-left hover:bg-white/[0.02] transition-colors">
                    <span className="text-[11.5px] text-white/40 tabular-nums shrink-0 w-[118px]">{fmt(r.created_at)}</span>
                    <span className="text-[12.5px] font-semibold truncate">{toolName}</span>
                    <Pill tone="neutral">{r.stage_id}</Pill>
                    <Pill tone={r.kind === 'image' || r.resp_image ? 'yellow' : 'neutral'}>{r.resp_image ? <><ImageIcon size={10} /> изображение</> : <><FileText size={10} /> текст</>}</Pill>
                    <span className="hidden sm:block text-[11px] text-white/35 truncate max-w-[180px]">{r.model}</span>
                    <span className="ml-auto flex items-center gap-2 shrink-0">
                      <span className="hidden sm:block text-[11px] text-white/35">{userLabel(r)}</span>
                      {(r.ptok || r.ctok) ? <span className="text-[10.5px] text-white/30 tabular-nums">{r.ptok ?? 0}→{r.ctok ?? 0} ток</span> : null}
                      {r.ms ? <span className="text-[10.5px] text-white/30 tabular-nums">{(r.ms / 1000).toFixed(1)} c</span> : null}
                      <ChevronDown size={15} className={`text-white/45 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {isOpen && (
                    <div className="px-3.5 pb-3.5 space-y-2.5 border-t border-white/[0.06] pt-3">
                      <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-white/45">
                        <Pill tone="neutral"><Eye size={10} /> {r.kind}</Pill>
                        <span>Модель: <span className="text-white/70">{r.model}</span></span>
                        {r.req_images > 0 && <span>· Приложено фото: <span className="text-white/70">{r.req_images}</span></span>}
                        <span>· Пользователь: <span className="text-white/70">{userLabel(r)}</span></span>
                      </div>
                      {r.req_system ? <TraceBlock label="Отправлено — system-промт" icon={ArrowDown} text={r.req_system} tone="in" /> : null}
                      <TraceBlock label={`Отправлено — сообщение (запрос)${r.req_images ? ` + ${r.req_images} фото` : ''}`} icon={ArrowDown} text={r.req_user || ''} tone="in" />
                      <TraceBlock label={r.resp_image ? 'Получено — ответ (плюс изображение, в витрине не хранится)' : 'Получено — ответ нейросети'} icon={ArrowUp} text={r.resp_text || (r.resp_image ? '[изображение]' : '')} tone="out" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
