import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Loader2, ChevronDown, Copy, Check, FileText, Image as ImageIcon, ArrowDown, ArrowUp, User, Layers } from 'lucide-react'
import { Card, SectionTitle, Pill, input } from '../ui'
import { adminPromptTrace, type PromptTraceRow } from '../api'
import { TOOLS, getTool } from '@/workspace/tools'

/* ── Ход промтов: полная картина СЕССИИ генерации — все запросы/ответы по этапам ──
   Сессия = вызовы одного пользователя в одном инструменте с разрывом не более 15 минут.
   Витрина хранит последние 1000 вызовов (prompt_trace), обновляется сама каждые 7 с. */

const POLL_MS = 7000
const SESSION_GAP = 15 * 60 * 1000

const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const fmtT = (ts: number) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const userLabel = (r: PromptTraceRow) => r.user_name || r.user_email || (r.user_public_id ? `ID ${r.user_public_id}` : r.user_id ? `#${r.user_id}` : '—')

/* человекочитаемое имя этапа */
const STAGE_RU: Record<string, string> = {
  detect: 'Анализ: тип и категория', detail: 'Характеристики', card: 'Товар + сверка фото',
  seo: 'SEO-текст', idea: 'AI-идея', info: 'Текст инфографики', modelspecs: 'Характеристики (примерка)',
  bgspecs: 'Характеристики (фон)', options: 'AI-варианты значения', refanalysis: 'Запрос №1 — промт «Анализ»',
  generate: 'Генерация', video: 'Видео',
}
const stageRu = (s: string) => STAGE_RU[s] || s

interface Session { key: string; toolId: string; user: string; rows: PromptTraceRow[]; from: number; to: number; ptok: number; ctok: number; hasImage: boolean; hasOutput: boolean }

/* «выходной» вызов — финальная генерация (картинка/видео), а не подготовка (detect/detail/analysis) */
const OUTPUT_STAGES = new Set(['generate', 'video'])
const isOutputCall = (r: PromptTraceRow) => OUTPUT_STAGES.has(r.stage_id) || r.kind === 'image' || !!r.resp_image

/* группировка плоского списка (desc) в сессии */
function toSessions(rows: PromptTraceRow[]): Session[] {
  const asc = [...rows].sort((a, b) => a.id - b.id)
  const out: Session[] = []
  for (const r of asc) {
    const last = out[out.length - 1]
    const sameTarget = last && last.toolId === r.tool_id && last.rows[0].user_id === r.user_id && r.created_at - last.to <= SESSION_GAP
    // новая генерация начинается, когда подготовительный вызов (detect/detail/analysis) приходит
    // ПОСЛЕ того, как в текущей сессии уже был output (generate/video). Так две генерации подряд
    // не слипаются в «8 этапов», а несколько output-вызовов (варианты/обложки) остаются вместе.
    const restart = sameTarget && last.hasOutput && !isOutputCall(r)
    if (sameTarget && !restart) {
      last.rows.push(r); last.to = r.created_at
      last.ptok += r.ptok || 0; last.ctok += r.ctok || 0
      last.hasImage = last.hasImage || !!r.resp_image
      last.hasOutput = last.hasOutput || isOutputCall(r)
    } else {
      out.push({ key: `${r.user_id}-${r.tool_id}-${r.id}`, toolId: r.tool_id, user: userLabel(r), rows: [r], from: r.created_at, to: r.created_at, ptok: r.ptok || 0, ctok: r.ctok || 0, hasImage: !!r.resp_image, hasOutput: isOutputCall(r) })
    }
  }
  return out.reverse() // свежие сессии сверху
}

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

/* один этап сессии: номер, что ушло, что вернулось */
function StageRow({ r, n }: { r: PromptTraceRow; n: number }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="relative pl-9">
      <span className="absolute left-0 top-0 w-6 h-6 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/35 text-[#F5C800] text-[11px] font-bold flex items-center justify-center">{n}</span>
      <span className="absolute left-[11px] top-6 bottom-0 w-px bg-white/[0.07]" />
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-2 flex-wrap text-left mb-2">
        <span className="text-[13px] font-semibold">{stageRu(r.stage_id)}</span>
        <Pill tone={r.resp_image ? 'yellow' : 'neutral'}>{r.resp_image ? <><ImageIcon size={10} /> изображение</> : <><FileText size={10} /> текст</>}</Pill>
        <span className="text-[11px] text-white/35">{fmtT(r.created_at)}</span>
        <span className="text-[11px] text-white/35 truncate max-w-[220px]">{r.model}</span>
        {(r.ptok || r.ctok) ? <span className="text-[10.5px] text-white/30 tabular-nums">{r.ptok ?? 0}→{r.ctok ?? 0} ток</span> : null}
        {r.ms ? <span className="text-[10.5px] text-white/30 tabular-nums">{(r.ms / 1000).toFixed(1)} c</span> : null}
        <ChevronDown size={14} className={`ml-auto text-white/40 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-2 pb-4">
          {r.req_system ? <TraceBlock label="Отправлено — system-промт" icon={ArrowDown} text={r.req_system} tone="in" /> : null}
          <TraceBlock label={`Отправлено — сообщение${r.req_images ? ` + ${r.req_images} фото` : ''}`} icon={ArrowDown} text={r.req_user || ''} tone="in" />
          <TraceBlock label={r.resp_image ? 'Получено — ответ (плюс изображение, в витрине не хранится)' : 'Получено — ответ нейросети'} icon={ArrowUp} text={r.resp_text || (r.resp_image ? '[изображение]' : '')} tone="out" />
        </div>
      )}
    </div>
  )
}

export default function PromptTraceSection({ token }: { token: string }) {
  const [tool, setTool] = useState('')
  const [rows, setRows] = useState<PromptTraceRow[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [auto, setAuto] = useState(true)

  const load = async (t = tool, silent = false) => {
    if (!token) { setErr('Нет админ-токена — войдите заново'); return }
    if (!silent) setLoading(true)
    setErr('')
    try { setRows((await adminPromptTrace(token, t || undefined, 300)).rows) }
    catch (e) { setErr((e as Error).message) }
    finally { if (!silent) setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line
  /* авто-обновление: тихий опрос каждые 7 с; пауза, когда вкладка браузера неактивна */
  useEffect(() => {
    if (!auto || !token) return
    const iv = window.setInterval(() => { if (!document.hidden) load(tool, true) }, POLL_MS)
    return () => window.clearInterval(iv)
  }, [auto, tool, token]) // eslint-disable-line

  const sessions = useMemo(() => toSessions(rows), [rows])

  return (
    <div>
      <SectionTitle title="Ход промтов" desc="Полная картина сессии генерации: все запросы к нейросети и её ответы, по этапам и по порядку. Сессия — работа одного пользователя в инструменте (разрыв до 15 минут). Хранятся последние 1000 вызовов." />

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
          <span className="text-[12px] text-white/40">{sessions.length} сессий · {rows.length} запросов</span>
          {err && <span className="text-[12px] text-[#EF4444]">{err}</span>}
        </div>

        {sessions.length === 0 && !loading ? (
          <div className="text-[13px] text-white/35 text-center py-10">Записей пока нет — запустите любую генерацию, и её ход появится здесь.</div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((ss) => {
              const isOpen = open === ss.key
              const toolName = /^tool-/.test(ss.toolId) ? getTool(ss.toolId).name : ss.toolId
              return (
                <div key={ss.key} className="rounded-xl border border-white/[0.08] bg-[#242424] overflow-hidden">
                  <button onClick={() => setOpen(isOpen ? null : ss.key)} className="w-full flex items-center gap-2.5 px-3.5 py-3 text-left hover:bg-white/[0.02] transition-colors">
                    <span className="text-[11.5px] text-white/40 tabular-nums shrink-0 w-[118px]">{fmt(ss.from)}</span>
                    <span className="text-[12.5px] font-semibold truncate">{toolName}</span>
                    <Pill tone="neutral"><Layers size={10} /> {ss.rows.length} этап{ss.rows.length === 1 ? '' : ss.rows.length < 5 ? 'а' : 'ов'}</Pill>
                    {ss.hasImage && <Pill tone="yellow"><ImageIcon size={10} /> изображение</Pill>}
                    <span className="ml-auto flex items-center gap-2 shrink-0">
                      <span className="hidden sm:flex items-center gap-1 text-[11px] text-white/35"><User size={11} /> {ss.user}</span>
                      {(ss.ptok || ss.ctok) ? <span className="text-[10.5px] text-white/30 tabular-nums">{ss.ptok}→{ss.ctok} ток</span> : null}
                      <ChevronDown size={15} className={`text-white/45 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {isOpen && (
                    <div className="px-3.5 pb-2 pt-3 border-t border-white/[0.06]">
                      <div className="text-[11.5px] text-white/40 mb-3">Сессия {fmtT(ss.from)} — {fmtT(ss.to)} · {ss.user} · этапы по порядку выполнения</div>
                      {ss.rows.map((r, i) => <StageRow key={r.id} r={r} n={i + 1} />)}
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
