import { useState, useRef, useEffect, useMemo } from 'react'
import { RotateCcw, Wand2, Eye, FileText, Star, Image as ImageIcon, CloudUpload, CloudDownload, Loader2, Plug, Check, ChevronLeft, ChevronRight, ChevronDown, Braces, ArrowRight, Coins, Gauge, BookOpen } from 'lucide-react'
import { SectionTitle, Field, input, Pill, Card } from '../ui'
import { TOOLS, type ToolDef, defaultCost as defCost, TOOL_STAGES, DEFAULT_REF_ANALYSIS, INFOGRAPHIC_ANALYSIS_PROMPT } from '@/workspace/tools'
import { modelsForKind, ZVENO_MODELS } from '../models'
import { TOOL_SURFACE, stageById, type PromptSurface } from '../stages'
import { adminZveno, type ZvenoSummary } from '../api'
import { fetchAdminConfig, saveAdminConfig } from '@/lib/config'
import { SYSTEM_DETAILED, SYSTEM_CARD } from '@/lib/ai'
import { type AISettings, configPayload } from '@/workspace/settings'

/* цена модели (₽/1k токенов) и контекст — из живого прайса провайдера */
type PriceInfo = { in: number | null; out: number | null; ctx: number | null }
const modelLabel = (id: string) => ZVENO_MODELS.find((m) => m.id === id)?.label || id

/* Справочник для разработчика: описание плейсхолдеров (ключ — токен без фигурных скобок) */
const PH_DESC: Record<string, [string, string]> = {
  type: ['Тип / название товара', 'vision-анализ → поле «Тип товара»'],
  category: ['Категория товара', 'vision-анализ → поле «Категория»'],
  specs: ['Характеристики «параметр: значение, …»', 'подробный анализ → таблица характеристик'],
  advantages: ['Преимущества (через «; »)', 'поле «О чём рассказать» — строки с ✦'],
  text: ['Сырой текст / описание сцены от пользователя', 'поле ввода инструмента'],
  format: ['Соотношение сторон словами («9:16 — строго вертикальный…»)', 'селектор «Формат кадра»'],
  ref: ['Авто-описание референса (если есть Photo 2)', 'подставляется автоматически'],
}
/* плейсхолдеры, реально используемые в шаблоне конкретного инструмента */
const usedPlaceholders = (tpl: string): string[] =>
  [...new Set((tpl.match(/\{(\w+)\}/g) || []).map((m) => m.slice(1, -1)))].filter((k) => PH_DESC[k])

function ModelSelect({ kind, value, fallback, onChange }: { kind: 'vision' | 'text' | 'image' | 'video'; value: string; fallback: string; onChange: (v: string) => void }) {
  const opts = modelsForKind(kind)
  const known = opts.some((o) => o.id === value)
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
      <option value="">По умолчанию — {fallback}</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{o.label} · {o.id}</option>)}
      {value && !known && <option value={value}>{value} (своя)</option>}
    </select>
  )
}

/* Нумерованный этап процесса внутри карточки инструмента */
function StageBlock({ n, title, desc, badge, children }: { n: number; title: string; desc?: string; badge?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative pl-10 pb-5 last:pb-0">
      <span className="absolute left-0 top-0 w-7 h-7 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/35 text-[#F5C800] text-[12px] font-bold flex items-center justify-center">{n}</span>
      <span className="absolute left-[13px] top-7 bottom-0 w-px bg-white/[0.07]" />
      <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-[13.5px]">{title}</span>{badge}</div>
      {desc && <p className="text-[12px] text-white/40 mt-0.5 mb-2.5">{desc}</p>}
      <div className="space-y-2.5">{children}</div>
    </div>
  )
}

/* Поле ввода звёзд: буфер-строка → плавный ввод (можно очистить, без скачков на 0),
   целое число фиксируется при потере фокуса или Enter. */
function StarInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [buf, setBuf] = useState(String(value))
  useEffect(() => { setBuf(String(value)) }, [value])
  const commit = () => { const n = Math.max(0, Math.min(100000, Math.round(Number(buf) || 0))); onCommit(n); setBuf(String(n)) }
  return (
    <input type="text" inputMode="numeric" value={buf}
      onChange={(e) => setBuf(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      className={`${input} !w-24 text-center font-bold`} />
  )
}

export default function PromptsSection({ settings, setSettings }: { settings: AISettings; setSettings: (s: AISettings) => void }) {
  const [active, setActive] = useState('tool-1')
  const [busy, setBusy] = useState<'push' | 'pull' | null>(null)
  const [syncMsg, setSyncMsg] = useState('')
  const [devOpen, setDevOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)

  /* себестоимость нейросети: живой баланс провайдера + расход по моделям + прайс (₽/1k) */
  const [zveno, setZveno] = useState<ZvenoSummary | null>(null)
  const [zvLoading, setZvLoading] = useState(false)
  const [zvErr, setZvErr] = useState('')
  const loadZveno = async () => {
    if (!settings.serverToken) return
    setZvLoading(true); setZvErr('')
    try { setZveno(await adminZveno(settings.serverToken)) } catch (e) { setZvErr((e as Error).message) }
    finally { setZvLoading(false) }
  }
  useEffect(() => { loadZveno() }, [settings.serverToken]) // eslint-disable-line react-hooks/exhaustive-deps
  const priceMap = useMemo(() => new Map<string, PriceInfo>((zveno?.pricing ?? []).map((p) => [p.id, { in: p.in, out: p.out, ctx: p.ctx }])), [zveno])

  /* прокрутка ленты вкладок: стрелки + колесо мыши (на десктопе горизонтальной полосы нет) */
  const tabsRef = useRef<HTMLDivElement>(null)
  const [arrows, setArrows] = useState({ left: false, right: false })
  const updateArrows = () => {
    const el = tabsRef.current
    if (!el) return
    setArrows({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }
  useEffect(() => {
    const el = tabsRef.current
    if (!el) return
    updateArrows()
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return // горизонтальный жест — не мешаем
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(updateArrows)
    ro.observe(el)
    return () => { el.removeEventListener('wheel', onWheel); ro.disconnect() }
  }, [])
  const scrollTabs = (dir: number) => tabsRef.current?.scrollBy({ left: dir * Math.max(220, (tabsRef.current.clientWidth || 400) * 0.7), behavior: 'smooth' })
  const set = (patch: Partial<AISettings>) => setSettings({ ...settings, ...patch })
  const setStage = (id: string, p: Partial<{ model: string; prompt: string }>) => {
    const cur = settings.stages[id] ?? { model: '', prompt: '', cost: 0 }
    set({ stages: { ...settings.stages, [id]: { ...cur, ...p } } })
  }
  /* этапы списания инструмента (с учётом правок админа из settings.stageCost) */
  const billStages = (t: ToolDef) => TOOL_STAGES[t.id] ?? [{ id: 'generate', label: t.kind === 'image' ? 'Генерация' : 'Генерация текста', cost: defCost(t.id, t.kind) }]
  const billCostOf = (t: ToolDef, stageId: string, fallback: number) => {
    const v = settings.stageCost[`${t.id}:${stageId}`]
    return typeof v === 'number' && v >= 0 ? v : fallback
  }
  const billTotal = (t: ToolDef) => billStages(t).reduce((a, st) => a + billCostOf(t, st.id, st.cost), 0)
  /* инструмент настроен вручную (промпт/модель/цена этапа отличается от дефолта) — для маркера на вкладке */
  const isCustomized = (t: ToolDef) =>
    !!settings.promptOverrides[t.id]?.trim() ||
    !!settings.systemOverrides[t.id]?.trim() ||
    !!settings.toolModels[t.id]?.trim() ||
    Object.keys(settings.stageCost).some((k) => k.startsWith(`${t.id}:`))

  /* публикация конфига на сервер — применяется ко ВСЕМ пользователям */
  const push = async () => {
    setBusy('push'); setSyncMsg('')
    try {
      await saveAdminConfig(settings.serverToken, configPayload(settings))
      setSyncMsg('Опубликовано: настройки действуют для всех пользователей')
    } catch (e) { setSyncMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(null) }
  }
  const pull = async () => {
    setBusy('pull'); setSyncMsg('')
    try {
      const cfg = await fetchAdminConfig(settings.serverToken)
      set({
        promptOverrides: cfg.promptOverrides ?? {}, systemOverrides: cfg.systemOverrides ?? {},
        toolModels: cfg.toolModels ?? {}, toolCost: cfg.toolCost ?? {}, stageCost: cfg.stageCost ?? {},
        stages: Object.fromEntries(Object.entries(cfg.stages ?? {}).map(([k, v]) => [k, { model: v.model ?? '', prompt: v.prompt ?? '', cost: 0 }])),
        models: { vision: cfg.models?.vision ?? '', text: cfg.models?.text ?? '', image: cfg.models?.image ?? '' },
        maxTokens: typeof cfg.maxTokens === 'number' && cfg.maxTokens > 0 ? cfg.maxTokens : 4000,
        plans: Array.isArray(cfg.plans) && cfg.plans.length ? cfg.plans : settings.plans,
      })
      setSyncMsg('Загружено с сервера')
    } catch (e) { setSyncMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  const renderToolBody = (t: ToolDef) => {
    const surface: PromptSurface = TOOL_SURFACE[t.id] ?? { stages: ['detect'], gen: t.kind === 'image' ? 'image' : 'text' }
    // tool-5 — настоящая видеогенерация (Zveno /v1/videos): свой список моделей, дефолт — последний Kling
    const genKind = t.id === 'tool-5' ? 'video' : t.kind === 'image' ? 'image' : 'text'
    const fallbackModel = t.id === 'tool-5'
      ? 'kwaivgi/kling-v3.0-std'
      : t.kind === 'image' ? (settings.models.image || 'google/gemini-3.1-flash-image-preview') : (settings.models.text || 'mistralai/mistral-small-3.2-24b-instruct')
    const steps = surface.stages.length + (surface.gen === 'none' ? 0 : 1)

    return (
      <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
        {/* заголовок активной категории */}
        <div className="flex items-center gap-3 flex-wrap pb-4 mb-5 border-b border-white/[0.06]">
          <t.icon size={18} className="text-[#F5C800] shrink-0" />
          <span className="font-['Unbounded'] font-bold text-[15px]">{t.name}</span>
          <Pill tone={t.kind === 'image' ? 'yellow' : 'neutral'}>{t.kind === 'image' ? 'изображение' : 'текст'}</Pill>
          <Pill tone="neutral">{steps} этап{steps === 1 ? '' : steps < 5 ? 'а' : 'ов'}</Pill>
          <Pill tone="green"><Star size={10} /> {billTotal(t)} ★</Pill>
          {isCustomized(t) && <Pill tone="yellow">изменено</Pill>}
        </div>
        <div>
            {(() => {
              let n = 0

              /* один подготовительный этап-промпт по ключу */
              const renderStage = (sid: string) => {
                if (sid === 'card') return (
                  <StageBlock key="card" n={++n} title="Анализ: товар + сверка фото"
                    desc="Vision-модель определяет товар (по фото «спереди»), проверяет, один ли это товар на ВСЕХ кадрах, и сверяет указанные пользователем ракурсы. Снисходительность к погрешности заложена в промт."
                    badge={<><Pill tone="yellow"><Eye size={10} /> vision</Pill><Pill tone="neutral">сверка</Pill></>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['card']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('card', { model: v })} /></Field>
                    <Field label="Промт «Товар + сверка ракурсов»"><textarea value={settings.stages['card']?.prompt || SYSTEM_CARD} onChange={(e) => setStage('card', { prompt: e.target.value })} rows={6} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                  </StageBlock>
                )
                if (sid === 'detect') return (
                  <StageBlock key="detect" n={++n} title="Анализ"
                    badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['detect']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('detect', { model: v })} /></Field>
                    <Field label="Промт «Анализ»"><textarea value={settings.stages['detect']?.prompt || (stageById('detect')?.defaultPrompt ?? '')} onChange={(e) => setStage('detect', { prompt: e.target.value })} rows={4} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                  </StageBlock>
                )
                if (sid === 'detail') {
                  const isInfo = t.id === 'tool-1' // у Инфографики этап объединяет характеристики и текст карточки
                  return (
                    <StageBlock key="detail" n={++n} title={isInfo ? 'Характеристики + О чём рассказать' : 'Анализ: характеристики'}
                      desc={isInfo ? undefined : 'Повторный разбор товара (Photo 1) → характеристики, преимущества, описание.'}
                      badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                      <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['detail']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('detail', { model: v })} /></Field>
                      <Field label={isInfo ? 'Промт «Характеристики + текст карточки»' : 'Промт «Характеристики»'}><textarea value={settings.stages['detail']?.prompt || SYSTEM_DETAILED} onChange={(e) => setStage('detail', { prompt: e.target.value })} rows={5} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                    </StageBlock>
                  )
                }
                // общий этап (seo/idea/info)
                const st = stageById(sid); if (!st) return null
                const cfg = settings.stages[sid] ?? { model: '', prompt: '', cost: 0 }
                return (
                  <StageBlock key={sid} n={++n} title={st.step} desc={st.desc}
                    badge={<><Pill tone={st.kind === 'vision' ? 'yellow' : 'neutral'}>{st.kind === 'vision' ? <><Eye size={10} /> vision</> : <><FileText size={10} /> текст</>}</Pill><Pill tone="neutral">общий этап</Pill></>}>
                    <Field label="Модель нейросети этапа"><ModelSelect kind={st.kind} value={cfg.model} fallback={st.defaultModel} onChange={(v) => setStage(sid, { model: v })} /></Field>
                    <Field label="Промпт этапа"><textarea value={cfg.prompt || st.defaultPrompt} onChange={(e) => setStage(sid, { prompt: e.target.value })} rows={4} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                  </StageBlock>
                )
              }

              const genDesc = surface.promptFromAnalysis
                ? undefined
                : surface.gen === 'video'
                  ? 'Отправляет собранный промпт и фото в видеомодель (Zveno /v1/videos). Модель выбирает сервер.'
                  : surface.gen === 'text'
                    ? 'Финальный этап: собирает данные предыдущих этапов и пишет текст.'
                    : surface.refAnalysis
                      ? 'Два запроса: сначала референс уходит с промтом «Анализ» (vision возвращает описание стиля), затем генерация идёт с фото товара БЕЗ референса — описание подмешивается текстом.'
                      : surface.directRefs
                        ? 'Один этап: промпт собирается из шаблона; загруженные пользователем референсы уходят в модель прямыми изображениями.'
                        : 'Единственный этап: генерация изображения по шаблону промпта.'

              return (
                <>
                  {surface.stages.map(renderStage)}

                  {surface.gen !== 'none' && (
                    <StageBlock n={++n} title={surface.gen === 'video' ? 'Генерация видео' : surface.gen === 'text' ? 'Генерация текста' : 'Генерация изображения'}
                      desc={genDesc}
                      badge={<Pill tone="yellow">{surface.gen === 'text' ? <><FileText size={10} /> текст</> : <><ImageIcon size={10} /> {surface.gen === 'video' ? 'video' : 'image'}</>}</Pill>}>
                      {surface.promptFromAnalysis ? (
                        <>
                          <Field label="Модель анализа (запрос №1)"><ModelSelect kind="vision" value={settings.stages['refanalysis']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('refanalysis', { model: v })} /></Field>
                          <Field label="Промт «Анализ»"><textarea value={settings.promptOverrides[`${t.id}:refanalysis`] || INFOGRAPHIC_ANALYSIS_PROMPT} onChange={(e) => set({ promptOverrides: { ...settings.promptOverrides, [`${t.id}:refanalysis`]: e.target.value } })} rows={10} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                          <Field label="Модель генерации (запрос №2)"><ModelSelect kind={genKind} value={settings.toolModels[t.id] || ''} fallback={fallbackModel} onChange={(v) => set({ toolModels: { ...settings.toolModels, [t.id]: v } })} /></Field>
                        </>
                      ) : (
                        <>
                          <Field label="Модель нейросети генерации"><ModelSelect kind={genKind} value={settings.toolModels[t.id] || ''} fallback={fallbackModel} onChange={(v) => set({ toolModels: { ...settings.toolModels, [t.id]: v } })} /></Field>
                          {surface.gen === 'text' && (
                            <Field label="System — роль модели"><textarea value={settings.systemOverrides[t.id] ?? t.defaultSystem ?? ''} onChange={(e) => set({ systemOverrides: { ...settings.systemOverrides, [t.id]: e.target.value } })} rows={2} className={`${input} resize-none text-[13px]`} /></Field>
                          )}
                          <Field label="Шаблон промпта генерации"><textarea value={settings.promptOverrides[t.id] ?? t.defaultTemplate} onChange={(e) => set({ promptOverrides: { ...settings.promptOverrides, [t.id]: e.target.value } })} rows={4} className={`${input} resize-y leading-relaxed text-[13px]`} /></Field>
                          {surface.refAnalysis && (
                            <Field label="Промт «Анализ» (описание стиля референса)">
                              <textarea value={settings.promptOverrides[`${t.id}:refanalysis`] ?? DEFAULT_REF_ANALYSIS} onChange={(e) => set({ promptOverrides: { ...settings.promptOverrides, [`${t.id}:refanalysis`]: e.target.value } })} rows={5} className={`${input} resize-y leading-relaxed text-[13px]`} />
                            </Field>
                          )}
                        </>
                      )}
                    </StageBlock>
                  )}
                </>
              )
            })()}

            {/* списание звёзд по этапам */}
            <div className="mt-1 rounded-xl border border-[#F5C800]/20 bg-[#F5C800]/[0.04] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold mb-3"><Star size={15} className="text-[#F5C800]" /> Списание звёзд по этапам</div>
              <div className="space-y-2">
                {billStages(t).map((st) => {
                  const key = `${t.id}:${st.id}`
                  const cur = billCostOf(t, st.id, st.cost)
                  return (
                    <div key={st.id} className="flex items-center gap-3">
                      <span className="flex-1 text-[13px] text-white/75 truncate">{st.label}</span>
                      <StarInput value={cur} onCommit={(n) => set({ stageCost: { ...settings.stageCost, [key]: n } })} />
                      <span className="text-[11px] text-white/40 w-20 shrink-0">{cur === 0 ? 'бесплатно' : '★ за этап'}</span>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 pt-3 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-[12px] text-white/50">Итого за полный проход</span>
                <span className="font-['Unbounded'] font-bold text-[#F5C800] text-[15px]">{billTotal(t)} ★</span>
              </div>
            </div>

            <button onClick={() => set({ promptOverrides: { ...settings.promptOverrides, [t.id]: '', [`${t.id}:refanalysis`]: '' }, systemOverrides: { ...settings.systemOverrides, [t.id]: '' }, toolModels: { ...settings.toolModels, [t.id]: '' }, toolCost: { ...settings.toolCost, [t.id]: defCost(t.id, t.kind) }, stageCost: Object.fromEntries(Object.entries(settings.stageCost).filter(([k]) => !k.startsWith(`${t.id}:`))) })}
              className="mt-4 flex items-center gap-1.5 text-[12px] text-white/45 hover:text-white"><RotateCcw size={13} /> Сбросить инструмент к значениям по умолчанию</button>

            {/* Плейсхолдеры и данные — раскрывающийся блок по активному инструменту */}
            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <button type="button" onClick={() => setDevOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2"><Braces size={14} className="text-[#F5C800]" /><span className="text-[13px] font-semibold">Плейсхолдеры и данные — {t.name}</span></span>
                <ChevronDown size={15} className={`text-white/50 transition-transform ${devOpen ? 'rotate-180' : ''}`} />
              </button>
              {devOpen && (() => {
                const tpl = settings.promptOverrides[t.id] || t.defaultTemplate
                const phs = usedPlaceholders(tpl)
                const refAsImage = !!surface.directRefs   // референс уходит прямым изображением (Photo 2…N)
                const refAsText = !!surface.refAnalysis    // референс описывается текстом (в генерацию фото НЕ уходит)
                // плейсхолдеры итогового промта tool-1: система заменяет их данными пользователя
                const T1_PH: [string, string][] = [
                  ['{type}', 'тип / название товара (этап «Анализ», с правками)'],
                  ['{category}', 'категория товара (тоже {categories})'],
                  ['{specs}', 'характеристики «параметр: значение, …» (этап 2)'],
                  ['{advantages}', '«О чём рассказать» — преимущества через «; »'],
                  ['{tagline}', 'поле «Дополнить или уточнить» (тоже {wishes})'],
                  ['{format}', 'соотношение сторон, напр. «3:4 (строго вертикальный кадр)»'],
                  ['{resolution}', 'разрешение 1K / 2K / 4K'],
                  ['{lang}', 'язык надписей на карточке'],
                  ['{color}', 'цвет товара из характеристик (если есть)'],
                ]
                return (
                  <div className="mt-3 space-y-4 text-[12.5px]">
                    {surface.promptFromAnalysis ? (
                      <>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Как ходят данные</div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="neutral">Запрос №1: промт «Анализ» + Photo 1 (референс)</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="neutral">ответ = промт генерации</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="yellow">Запрос №2: промт + Photo 1 (товар)</Pill>
                          </div>
                          <p className="text-[11.5px] text-white/40 mt-2">В каждом запросе одно фото — Photo 1: в запросе №1 это референс, в запросе №2 это фото товара. Фото референса в генерацию не уходит. Если референс не загружен — запрос №1 выполняется без него (промт «Анализ» должен предусмотреть этот случай).</p>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры — система заменит их данными пользователя</div>
                          <div className="rounded-lg border border-white/10 overflow-hidden">
                            {T1_PH.map(([k, v]) => (
                              <div key={k} className="grid grid-cols-[110px_1fr] gap-2 px-3 py-1.5 border-b border-white/[0.06] last:border-0">
                                <span className="font-mono text-[#F5C800]">{k}</span><span className="text-white/65">{v}</span>
                              </div>
                            ))}
                          </div>
                          <p className="text-[11px] text-white/40 mt-2">Плейсхолдеры вставляются в итоговый промт (ответ запроса №1) — промт «Анализ» должен сохранить их в DATA-блоке как есть. Если в итоговом промте плейсхолдеров нет, система добавит DATA-блок с данными в конец автоматически. Работают только слова из списка.</p>
                        </div>
                      </>
                    ) : (
                      <>
                        {t.kind === 'image' && (
                          <div>
                            <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Входные изображения</div>
                            <div className="grid sm:grid-cols-2 gap-2">
                              <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 1</span> <span className="text-white/65">— фото пользователя (1-е)</span></div>
                              {refAsImage && <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 2…N</span> <span className="text-white/65">— референсы, уходят прямыми изображениями</span></div>}
                            </div>
                            {refAsText && <p className="text-[11px] text-white/40 mt-2">Референс в генерацию фото НЕ уходит — только его текстовое описание из промта «Анализ».</p>}
                          </div>
                        )}
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры шаблона генерации</div>
                          <div className="rounded-lg border border-white/10 overflow-hidden">
                            {Object.keys(PH_DESC).map((k) => {
                              const inTpl = phs.includes(k)
                              return (
                                <div key={k} className="grid grid-cols-[92px_1fr] sm:grid-cols-[112px_1.2fr_1.1fr] gap-2 px-3 py-2 border-b border-white/[0.06] last:border-0 items-baseline">
                                  <span className="flex items-center gap-1.5"><span className="font-mono text-[#F5C800]">{'{' + k + '}'}</span>{inTpl && <span className="text-[9px] px-1 py-px rounded bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30">в шаблоне</span>}</span>
                                  <span className="text-white/75">{PH_DESC[k][0]}</span>
                                  <span className="text-white/40 text-[11px] col-span-2 sm:col-span-1 -mt-1 sm:mt-0">{PH_DESC[k][1]}</span>
                                </div>
                              )
                            })}
                          </div>
                          <p className="text-[11px] text-white/40 mt-2">Зелёная метка — плейсхолдер уже есть в текущем шаблоне. Работают только слова из списка: своё (например <span className="font-mono">{'{цвет}'}</span>) не подставится.</p>
                        </div>
                      </>
                    )}
                  </div>
                )
              })()}
            </div>

            {/* Инструкция по созданию промтов — раскрывающийся блок */}
            <div className="mt-4 border-t border-white/[0.06] pt-4">
              <button type="button" onClick={() => setGuideOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2"><BookOpen size={14} className="text-[#F5C800]" /><span className="text-[13px] font-semibold">Инструкция по созданию промтов</span></span>
                <ChevronDown size={15} className={`text-white/50 transition-transform ${guideOpen ? 'rotate-180' : ''}`} />
              </button>
              {guideOpen && (
                <div className="mt-3 space-y-4 text-[12.5px] text-white/70 leading-relaxed">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Два вида промтов</div>
                    <p><span className="text-white/90 font-semibold">Анализ</span> — нейросеть смотрит на фото и возвращает данные в строгом виде (JSON). Меняйте формулировки (тон, критерии, количество пунктов), но не трогайте структуру ответа — иначе поля пользователя останутся пустыми.</p>
                    <p className="mt-1.5"><span className="text-white/90 font-semibold">Генерация</span> — свободное текстовое задание: что нарисовать (или написать), в каком стиле, что запрещено.</p>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Правила</div>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Пишите простым русским и конкретно: «крупный товар по центру, чистый светлый фон», а не «сделай красиво».</li>
                      <li>Не просите выдумывать факты, которых нет на фото (цены, размеры, состав).</li>
                      <li>Соотношение сторон не прописывайте цифрами — оно подставляется системой (селектор «Формат»).</li>
                      <li>Запреты формулируйте явно: «без людей», «без водяных знаков», «не менять форму товара».</li>
                      <li>Если стиль должен браться с референса — не задавайте жёстко свои цвета и фон: они перебьют референс.</li>
                    </ul>
                  </div>
                  {surface.promptFromAnalysis && (
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Промт «Анализ» этой категории</div>
                      <ul className="list-disc pl-4 space-y-1">
                        <li>Задача промта — заставить нейросеть вернуть ГОТОВЫЙ промт генерации одним текстом, без пояснений и списков «вот варианты».</li>
                        <li>Опишите, что взять с референса: палитру, композицию, типографику, плашки, свет.</li>
                        <li>Предусмотрите случай «референс не загружен»: например, «если референса нет — предложи современный чистый стиль сам».</li>
                        <li>Данные о товаре подставляются в плейсхолдеры <span className="font-mono">{'{type}'}</span>, <span className="font-mono">{'{category}'}</span>, <span className="font-mono">{'{advantages}'}</span> и др. — промт «Анализ» должен велеть сохранить их как есть (см. DATA-блок дефолтного промта). Если плейсхолдеров в ответе нет — система добавит DATA-блок в конец сама.</li>
                      </ul>
                    </div>
                  )}
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Применение</div>
                    <p>Правки действуют только в этом браузере, пока не нажата кнопка «Опубликовать» наверху — после неё промты работают для всех пользователей. «Загрузить» — забрать текущие серверные настройки.</p>
                  </div>
                </div>
              )}
            </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <SectionTitle title="Промты и пайплайн" desc="Выберите категорию вкладкой сверху — настройки откроются только для неё. Для каждого этапа (анализ → обработка → генерация) — своя нейросеть, промпт и цена в звёздах." />

      {/* синхронизация с сервером */}
      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-1"><Plug size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Публикация на сервер</span></div>
        <p className="text-[12px] text-white/40 mb-3">Без публикации настройки действуют только в этом браузере. API-токен — из файла .env на сервере (ADMIN_TOKEN).</p>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input type="password" value={settings.serverToken} onChange={(e) => set({ serverToken: e.target.value })} placeholder="API-токен админки" className={`${input} flex-1`} />
          <div className="flex gap-2">
            <button onClick={pull} disabled={!settings.serverToken || busy !== null} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-4 py-2.5 text-sm text-white/70 hover:border-white/25 disabled:opacity-40">{busy === 'pull' ? <Loader2 size={14} className="animate-spin" /> : <CloudDownload size={14} />} Загрузить</button>
            <button onClick={push} disabled={!settings.serverToken || busy !== null} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">{busy === 'push' ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />} Опубликовать</button>
          </div>
        </div>
        {syncMsg && <div className={`mt-2.5 flex items-center gap-1.5 text-[12.5px] ${syncMsg.startsWith('Ошибка') ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{!syncMsg.startsWith('Ошибка') && <Check size={13} />}{syncMsg}</div>}
      </Card>

      {/* себестоимость нейросети + единый лимит токенов */}
      <Card className="mb-5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2"><Coins size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Себестоимость и лимит нейросети</span></div>
          <button onClick={loadZveno} disabled={!settings.serverToken || zvLoading} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-[12px] text-white/70 hover:border-white/25 disabled:opacity-40">{zvLoading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Обновить</button>
        </div>
        <p className="text-[12px] text-white/40 mb-3">Реальный расход у провайдера и цена моделей (₽ за 1000 токенов). Данные по API-токену админки.</p>

        {/* единый лимит токенов */}
        <div className="flex items-center gap-3 mb-4 flex-wrap rounded-xl border border-white/[0.08] bg-[#262626] px-3.5 py-3">
          <Gauge size={16} className="text-[#F5C800] shrink-0" />
          <span className="text-[13px] font-semibold text-white/85">Лимит токенов на ответ</span>
          <StarInput value={settings.maxTokens} onCommit={(n) => set({ maxTokens: Math.max(256, Math.min(8000, n)) })} />
          <span className="text-[11.5px] text-white/40 flex-1 min-w-[200px] leading-snug">Общий пол для этапов анализа и текста — любой модели (включая reasoning) хватит, чтобы не обрезать ответ. На генерацию картинок не влияет. Применяется после «Опубликовать».</span>
        </div>

        {!settings.serverToken ? (
          <div className="text-[12px] text-white/30">Укажите API-токен выше, чтобы увидеть себестоимость по моделям.</div>
        ) : zvErr ? (
          <div className="text-[12px] text-[#EF4444]">{zvErr}</div>
        ) : !zveno ? (
          <div className="text-[12px] text-white/30">{zvLoading ? 'Загрузка…' : 'Нажмите «Обновить».'}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Баланс Zveno</div>
                <div className="font-semibold text-[#22C55E] text-[15px]">{zveno.credits?.balance != null ? `${zveno.credits.balance.toFixed(2)} ₽` : '—'}</div>
              </div>
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Израсходовано всего</div>
                <div className="font-semibold text-[15px]">{zveno.credits?.totalUsage != null ? `${zveno.credits.totalUsage.toFixed(0)} ₽` : '—'}</div>
              </div>
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Учтено по вызовам</div>
                <div className="font-semibold text-[15px]">{zveno.totals.sum_rub.toFixed(2)} ₽ <span className="text-white/40 text-[12px] font-normal">· {zveno.totals.n}</span></div>
              </div>
            </div>

            {zveno.byModel.length ? (
              <div className="rounded-lg border border-white/10 overflow-hidden text-[12px]">
                <div className="grid grid-cols-[1.7fr_0.9fr_0.7fr_0.7fr] gap-2 px-3 py-1.5 bg-white/[0.03] text-white/45 text-[11px] uppercase tracking-wider">
                  <span>Модель</span><span className="text-right">₽/1k вх·вых</span><span className="text-right">токены</span><span className="text-right">расход ₽</span>
                </div>
                {zveno.byModel.map((m) => {
                  const p = priceMap.get(m.model)
                  return (
                    <div key={m.model} className="grid grid-cols-[1.7fr_0.9fr_0.7fr_0.7fr] gap-2 px-3 py-1.5 border-t border-white/[0.05] items-baseline">
                      <span className="truncate text-white/75" title={m.model}>{modelLabel(m.model)} <span className="text-white/30">· {m.n}×</span></span>
                      <span className="text-right font-mono text-white/55">{p ? `${p.in ?? '—'}·${p.out ?? '—'}` : '—'}</span>
                      <span className="text-right text-white/55">{((m.in_tok + m.out_tok) / 1000).toFixed(1)}k</span>
                      <span className="text-right text-[#F5C800]">{m.sum_rub ? m.sum_rub.toFixed(2) : '—'}</span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="text-[12px] text-white/30">Пока нет вызовов с привязкой к модели — появятся после новых генераций.</div>
            )}
          </>
        )}
      </Card>

      <div className="flex items-center gap-2 mb-3"><Wand2 size={16} className="text-[#F5C800]" /><span className="font-['Unbounded'] font-bold text-sm">Инструменты генерации</span></div>

      {/* вкладки категорий: клик — открывается одна категория; лента листается стрелками и колесом мыши */}
      <div className="relative mb-4">
        {arrows.left && (
          <button type="button" onClick={() => scrollTabs(-1)} aria-label="Прокрутить влево"
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#2e2e2e] border border-white/15 shadow-lg flex items-center justify-center text-white/70 hover:text-[#F5C800] hover:border-[#F5C800]/40 transition-colors">
            <ChevronLeft size={16} />
          </button>
        )}
        {arrows.right && (
          <button type="button" onClick={() => scrollTabs(1)} aria-label="Прокрутить вправо"
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#2e2e2e] border border-white/15 shadow-lg flex items-center justify-center text-white/70 hover:text-[#F5C800] hover:border-[#F5C800]/40 transition-colors">
            <ChevronRight size={16} />
          </button>
        )}
        <div ref={tabsRef} onScroll={updateArrows} className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
          {TOOLS.map((t) => {
            const on = active === t.id
            return (
              <button key={t.id} onClick={() => setActive(t.id)}
                className="relative shrink-0 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors"
                style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', color: on ? '#F5C800' : 'rgba(255,255,255,0.65)', background: on ? 'rgba(245,200,0,0.1)' : '#242424' }}>
                <t.icon size={15} className={on ? 'text-[#F5C800]' : 'text-white/40'} />
                {t.name}
                {isCustomized(t) && <span className="w-1.5 h-1.5 rounded-full bg-[#F5C800] shrink-0" title="настроено вручную" />}
              </button>
            )
          })}
        </div>
      </div>

      {renderToolBody(TOOLS.find((t) => t.id === active) ?? TOOLS[0])}
    </div>
  )
}
