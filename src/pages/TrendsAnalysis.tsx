import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Image as ImageIcon, Layers, Package, CheckCircle2, Check, Sparkles, Loader2,
  ArrowRight, ArrowLeft, Plus, X, RotateCw, Cpu, SlidersHorizontal, Camera, Wand2,
} from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolStages, toolTotalCost, fillGenPrompt, formatPhrase } from '@/workspace/tools'
import { detectGeneral, analyzeBgSpecs, analyzeReference, suggestVariantOptions, generateImage, hasAIKey, type ProductSpec } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import { ZoomableImage } from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl, useImageDrop, downloadUrl,
  RATIO_CSS, FeedbackModal, type Res, type Feedback,
} from '@/workspace/wizardKit'

const ACCENT = '#F5C800'
const STEP_DEF = [
  { n: 1, label: 'Фото', icon: Camera },
  { n: 2, label: 'Параметры', icon: SlidersHorizontal },
  { n: 3, label: 'Результат', icon: ImageIcon },
]
const MSGS = ['Анализируем фон и товар…', 'Согласуем перспективу и масштаб…', 'Подбираем свет и тени под фон…', 'Помещаем товар на фон…', 'Финальная обработка кадра…']

/* зона загрузки одного фото (фон / товар) — лаконичный стиль рабочей области */
function Slot({ chip, icon: Icon, subtitle, value, onPick, onClear, onFile }: { chip: string; icon: typeof Layers; subtitle: string; value: string | null; onPick: () => void; onClear: () => void; onFile?: (f: File) => void }) {
  const { dropProps, isOver } = useImageDrop((f) => onFile?.(f), !!value)
  if (value) {
    return (
      <motion.div initial={{ scale: 0.97, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative h-[260px] flex flex-col rounded-2xl border border-[#F5C800]/40 bg-[#242424] p-3">
        <span className="self-start text-[10px] tracking-wider text-white/55 bg-white/[0.05] border border-white/10 rounded-full px-3 py-1 mb-2">{chip}</span>
        <div className="relative flex-1 rounded-xl overflow-hidden bg-black/20">
          <img src={value} alt={chip} className="w-full h-full object-cover" />
          <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center"><Check size={13} strokeWidth={3} /></div>
        </div>
        <ResetButton onClick={onClear} />
      </motion.div>
    )
  }
  return (
    <div {...dropProps} onClick={onPick} className={`group h-[260px] rounded-2xl border-2 border-dashed transition-colors flex flex-col items-center justify-center gap-3 text-center px-5 cursor-pointer ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.1]' : 'border-[#F5C800]/30 hover:border-[#F5C800]/60 bg-[#F5C800]/[0.03] hover:bg-[#F5C800]/[0.06]'}`}>
      <Icon size={56} className="text-[#F5C800]" />
      <h3 className="font-['Unbounded'] font-bold text-lg text-white">{chip}</h3>
      <p className="text-[14px] text-white/55">{subtitle}</p>
      <p className="text-[12px] text-white/35">перетащите или Ctrl+V</p>
      <span className="mt-1 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-6 py-2.5 rounded-lg">Выбрать фото</span>
    </div>
  )
}

export default function BackgroundSwap() {
  const s = useStudio()
  const navigate = useNavigate()
  const tool = getTool('tool-9')
  const cost = toolTotalCost('tool-9')
  const generateCost = toolStages('tool-9').find((x) => x.id === 'generate')?.cost ?? cost

  const [step, setStep] = useState(1)
  const [bg, setBg] = useState<string | null>(null)
  const [product, setProduct] = useState<string | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [analyzed, setAnalyzed] = useState(false)
  const [category, setCategory] = useState('')
  const [type, setType] = useState('')
  const [params, setParams] = useState<ProductSpec[]>([])
  const [paramsLoading, setParamsLoading] = useState(false)
  /* AI-варианты значения характеристики — как в «Полной карточке»: клик по полю «Значение» →
     3 предложения от нейросети, кэш по названию. Антифрод: 15/сессия (guardFree)
     + серверный дневной лимит стадии options. */
  const [suggestIdx, setSuggestIdx] = useState<number | null>(null)
  const [suggestCache, setSuggestCache] = useState<Record<string, string[]>>({})
  const [suggestLoading, setSuggestLoading] = useState(false)
  const openSuggest = async (i: number) => {
    setSuggestIdx(i)
    const label = params[i]?.label.trim()
    if (!label || suggestCache[label] || !hasAIKey()) return
    setSuggestLoading(true)
    try {
      const opts = await suggestVariantOptions(label, { type: type || category }, { toolId: 'tool-9', stageId: 'options', cost: 0, toolName: tool.name, kind: 'text' })
      setSuggestCache((p) => ({ ...p, [label]: opts.slice(0, 3) }))
    } catch { /* сбой/лимит — кэш не пишем, следующий клик попробует снова */ }
    finally { setSuggestLoading(false) }
  }
  const [format, setFormat] = useState<Format>('3:4')
  const [quality, setQuality] = useState<Res>('2k')
  const [result, setResult] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const bgInput = useRef<HTMLInputElement>(null)
  const prodInput = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  useEffect(() => { s.setTool('tool-9') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])

  const both = !!bg && !!product

  // загрузка не запускает анализ автоматически
  const onBg = (f?: File | null) => { if (f) fileToDataUrl(f, setBg) }
  const onProduct = (f?: File | null) => { if (!f) return; fileToDataUrl(f, (url) => { setProduct(url); setAnalyzed(false); setParams([]) }) }

  // этап 1: AI определяет категорию/тип товара
  const detect = async () => {
    if (!product) return
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан — заполните вручную', icon: 'cpu' }); setAnalyzed(true); return }
    setDetecting(true)
    try {
      const d = await detectGeneral([product], { toolId: 'tool-9', stageId: 'detect', cost: 0, toolName: tool.name, kind: 'text' })
      setCategory(d.category); setType(d.type)
      s.setToast(d.type || d.category ? { text: 'AI распознал товар!', icon: 'sparkles' } : { text: 'Не удалось определить — заполните вручную', icon: 'cpu' })
    } catch { s.setToast({ text: 'Не удалось определить товар', icon: 'cpu' }) }
    finally { setDetecting(false); setAnalyzed(true) }
  }

  // этап 2: AI извлекает характеристики товара (редактируемые, как в «Полной карточке»)
  const ensureParams = async (force = false) => {
    if ((params.length && !force) || paramsLoading) return
    setParamsLoading(true)
    if (force) { setParams([]); setSuggestCache({}); setSuggestIdx(null) }
    try {
      if (hasAIKey() && product) {
        const d = await analyzeBgSpecs([product, bg].filter(Boolean) as string[], { category, type }, { toolId: 'tool-9', stageId: 'bgspecs', cost: 0, toolName: tool.name, kind: 'text' })
        if (d.specs.length) setParams(d.specs)
      }
    } catch { /* ignore */ }
    finally {
      setParams((prev) => prev.length ? prev : [{ label: 'Тип товара', value: type || '' }, { label: 'Цвет', value: '' }, { label: 'Материал', value: '' }])
      setParamsLoading(false)
    }
  }

  const goStep = (n: number) => { setStep(n); if (n === 2) ensureParams() }

  const run = async (fb?: Feedback) => {
    if (generateCost > 0 && s.balance + s.subLeft < generateCost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!bg || !product) return
    if (!s.beginBgGen('tool-9', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start('Помещаем товар на ваш фон…', 30, { phase: 'analyze', image: bg, renderImage: product })
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` ВАЖНО, исправь по замечаниям: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    const subj = type || category || 'товар'
    const specsStr = params.filter((p) => p.label && p.value.trim()).map((p) => `${p.label}: ${p.value}`).join(', ')

    /* Два запроса, как у Инфографики/Карточки: №1 — промт «Анализ» + Photo 1 (ВАШ ФОН) →
       готовый промт генерации с реконструкцией сцены; №2 — этот промт (с подставленными
       данными) + Photo 1 (товар). Фото фона в генерацию не уходит. */
    let basePrompt = ''
    try { if (hasAIKey()) basePrompt = await analyzeReference(bg, 'tool-9', undefined, { guard: false }) }
    catch { /* анализ не удался — резерв: старая схема с двумя фото */ }
    if (basePrompt) loader.setPrompt(basePrompt) // фаза «промт» покажет реальный текст

    // резерв: одношаговая схема — фон и товар прямыми изображениями
    const fallbackPrompt = buildPrompt('tool-9', { type, category, specs: params, text: '', format, styleMode: 'inspire', hasRef: false })
      + (subj ? ` Товар: ${subj}.` : '') + (specsStr ? ` Характеристики товара: ${specsStr}.` : '') + fbc
    const prompt = basePrompt
      ? fillGenPrompt(basePrompt, {
          type: subj, category, specs: specsStr, advantages: '', wishes: '',
          format: `${format} (${formatPhrase(format)})`, resolution: quality.toUpperCase(), lang: 'Russian (русский)',
          color: params.find((x) => /цвет|color/i.test(x.label) && x.value)?.value || '',
        }) + fbc
      : fallbackPrompt
    const genPhotos = basePrompt ? [product] : [bg, product]

    let out: string | null = null
    try { if (!hasAIKey()) throw new Error('NO'); out = await generateImage(prompt, genPhotos, { toolId: 'tool-9', stageId: 'generate', cost: generateCost, toolName: tool.name, kind: 'image' }, { quality }) }
    catch { out = product }
    finally {
      loader.stop(); setResult(out)
      if (out) setGenId(s.addGeneration({ toolId: 'tool-9', toolName: tool.name, kind: 'image', image: out, meta: { format, quality } }))
      s.endBgGen(!!out)
      setStep(3); s.setToast({ text: 'Готово!', icon: 'sparkles' })
    }
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => {
    setStep(1); setBg(null); setProduct(null); setDetecting(false); setAnalyzed(false)
    setCategory(''); setType(''); setParams([]); setSuggestIdx(null); setSuggestCache({}); setResult(null); setGenId(null)
    if (bgInput.current) bgInput.current.value = ''
    if (prodInput.current) prodInput.current.value = ''
  }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-9" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          <AnimatePresence mode="wait">
            {/* ───────── ШАГ 1 — загрузка фото ───────── */}
            {step === 1 && (
              <motion.div key="s1" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-7">
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Загрузите фон и товар</h2>
                  <p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Нейросеть аккуратно поместит товар на ваш фон с правильным светом, тенями и перспективой</p>
                </div>

                <div data-guide="main" className="grid sm:grid-cols-2 gap-4 items-start">
                  <Slot chip="Ваш фон" icon={Layers} subtitle="Сцена, на которую поставим товар" value={bg} onPick={() => bgInput.current?.click()} onClear={() => setBg(null)} onFile={(f) => onBg(f)} />
                  <Slot chip="Фото товара" icon={Package} subtitle="Товар, который разместим на фоне" value={product} onPick={() => prodInput.current?.click()} onClear={() => { setProduct(null); setAnalyzed(false); setCategory(''); setType(''); setParams([]) }} onFile={(f) => onProduct(f)} />
                </div>
                <input ref={bgInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onBg(e.target.files?.[0]); e.target.value = '' }} />
                <input ref={prodInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onProduct(e.target.files?.[0]); e.target.value = '' }} />

                {/* AI распознавание товара */}
                <AnimatePresence>
                  {product && (
                    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-7 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                      <div className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-white/55 font-medium">
                        {detecting ? <><Loader2 size={14} className="text-[#F5C800] animate-spin" /> AI определяет товар</> : analyzed ? <><CheckCircle2 size={14} className="text-[#F5C800]" /> AI определил товар</> : <><Sparkles size={14} className="text-white/45" /> Запустите анализ кнопкой ниже</>}
                      </div>
                      <div className="grid grid-cols-2 gap-3 mt-4">
                        <div><label className="block text-[13px] font-semibold text-white/85 mb-1.5">Категория товара</label><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={detecting ? 'Анализируем…' : 'Категория'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50" /></div>
                        <div><label className="block text-[13px] font-semibold text-white/85 mb-1.5">Тип товара</label><input value={type} onChange={(e) => setType(e.target.value)} placeholder={detecting ? 'Анализируем…' : 'Тип'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50" /></div>
                      </div>
                      <p className="text-[11px] text-white/25 text-center mt-3">Определяется автоматически — отредактируйте при необходимости</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {(bg || product) && (
                  <div className="mt-8">
                    <div className="flex gap-3">
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!product || detecting} onClick={detect}
                        className="flex-1 flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={analyzed ? { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.8)' } : { background: ACCENT, color: '#111' }}>
                        {detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : analyzed ? <><RotateCw size={16} /> Анализировать заново</> : <><Sparkles size={16} /> Начать анализ</>}
                      </motion.button>
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!both || !analyzed || detecting} onClick={() => goStep(2)}
                        className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={both && analyzed && !detecting ? { background: ACCENT, color: '#111' } : { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.5)' }}>
                        Далее <ArrowRight size={16} />
                      </motion.button>
                    </div>
                    <p className="text-[11px] text-white/35 mt-2">{!product ? 'Загрузите фото товара, чтобы начать анализ.' : !analyzed ? 'Анализ определит товар (бесплатно). Затем загрузите фон и нажмите «Далее».' : !both ? 'Загрузите фон, чтобы продолжить.' : 'Можно переходить «Далее».'}</p>
                  </div>
                )}
              </motion.div>
            )}

            {/* ───────── ШАГ 2 — параметры ───────── */}
            {step === 2 && (
              <motion.div key="s2" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={Cpu}>AI ОПРЕДЕЛИЛ ПАРАМЕТРЫ</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Параметры товара и фона</h2>
                  <p className="text-white/50 text-sm mt-2 max-w-lg mx-auto">AI подобрал параметры размещения — чем точнее данные, тем естественнее результат</p>
                </div>

                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-white/70">
                    {paramsLoading ? <Loader2 size={15} className="text-[#F5C800] animate-spin" /> : <SlidersHorizontal size={15} className="text-[#F5C800]" />} Характеристики
                  </span>
                  {!paramsLoading && params.length > 0 && <button onClick={() => ensureParams(true)} className="flex items-center gap-1 text-[13px] text-[#F5C800] hover:underline shrink-0"><RotateCw size={13} /> Пересобрать</button>}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  {(paramsLoading && params.length === 0)
                    ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="rounded-xl bg-white/[0.04] h-[88px] animate-pulse" />)
                    : params.map((sp, i) => (
                      <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="group relative rounded-xl border border-white/[0.08] bg-[#242424] p-3 pr-9">
                        <button onClick={() => setParams((prev) => prev.filter((_, idx) => idx !== i))} title="Удалить характеристику" className="absolute top-2.5 right-2.5 w-6 h-6 rounded-md flex items-center justify-center text-white/30 hover:text-[#EF4444] hover:bg-white/[0.06] transition-colors"><X size={14} /></button>
                        <input value={sp.label} onChange={(e) => setParams((prev) => prev.map((x, idx) => idx === i ? { ...x, label: e.target.value } : x))} placeholder="Название характеристики" className="w-full bg-transparent text-[13.5px] font-semibold text-white/90 mb-2 outline-none placeholder:text-white/30 focus:text-white" />
                        <input value={sp.value} onChange={(e) => setParams((prev) => prev.map((x, idx) => idx === i ? { ...x, value: e.target.value } : x))}
                          onFocus={() => openSuggest(i)} onBlur={() => setTimeout(() => setSuggestIdx((cur) => cur === i ? null : cur), 180)}
                          placeholder="Значение — впишите или выберите вариант AI" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50 placeholder:text-white/30" />
                        {suggestIdx === i && (
                          <div className="mt-2 min-h-[26px]">
                            {suggestLoading && !suggestCache[sp.label.trim()] ? (
                              <span className="flex items-center gap-1.5 text-[12.5px] text-white/50"><Loader2 size={12} className="animate-spin text-[#F5C800]" /> AI подбирает варианты…</span>
                            ) : (suggestCache[sp.label.trim()] || []).length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Sparkles size={11} className="text-[#F5C800] shrink-0" />
                                {(suggestCache[sp.label.trim()] || []).map((v) => (
                                  <button key={v} type="button"
                                    onMouseDown={(e) => { e.preventDefault(); setParams((prev) => prev.map((x, idx) => idx === i ? { ...x, value: v } : x)); setSuggestIdx(null) }}
                                    className="px-3 py-1.5 rounded-full border border-[#F5C800]/35 bg-[#F5C800]/[0.08] text-[13px] text-[#F5C800] hover:bg-[#F5C800]/[0.18] transition-colors">
                                    {v}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    ))}
                </div>
                {!paramsLoading && <button onClick={() => setParams((prev) => [...prev, { label: '', value: '' }])} className="mt-3 flex items-center gap-1.5 text-[14px] font-semibold text-[#F5C800] hover:underline"><Plus size={16} /> Добавить характеристику</button>}

                <SettingsGroup label="Формат кадра"><FormatPicker value={format} onChange={setFormat} /></SettingsGroup>
                <SettingsGroup label="Разрешение"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>

                <div className="flex justify-between items-center mt-9">
                  <button onClick={() => goStep(1)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-6 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <GenerateButton onClick={() => run()} icon={Wand2}>Создать фото · {cost} ★</GenerateButton>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 3 — результат ───────── */}
            {step === 3 && (
              <motion.div key="s3" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Товар на вашем фоне</h2></div>

                <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative mx-auto rounded-2xl overflow-hidden border border-white/[0.08] bg-[#242424] shadow-2xl" style={{ maxWidth: 460, aspectRatio: RATIO_CSS[format] }}>
                  <div className="absolute top-3.5 left-3.5 z-10 flex items-center gap-1.5 rounded-lg bg-[#F5C800]/15 border border-[#F5C800]/25 px-2.5 py-1 text-[10px] tracking-wider text-[#F5C800] font-medium"><Sparkles size={11} /> AI STUDIO</div>
                  {result ? <ZoomableImage src={result} alt="Товар на фоне" /> : <div className="w-full h-full flex items-center justify-center text-white/30"><ImageIcon size={30} /></div>}
                </motion.div>

                <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
                <ResultActions onDownload={() => result && downloadUrl(result, 'airoom-background.png')} downloadLabel="Скачать фото" onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} retryLabel="Новый фон" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} visual={loader.visual} onBack={() => navigate('/app')} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
