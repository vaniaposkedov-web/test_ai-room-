import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  UserRound, Package, SlidersHorizontal, Image as ImageIcon, CheckCircle2, Check,
  Sparkles, Cpu, Loader2, ArrowRight, ArrowLeft, Download,
  Share2, ThumbsUp, ThumbsDown, Home, Wand2, Plus, Info, Camera, ChevronDown, RotateCw, X,
} from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, toolStages } from '@/workspace/tools'
import { detectGeneral, generateImage, hasAIKey, analyzeModelSpecs, suggestVariantOptions, type ProductSpec, type VariantSpec } from '@/lib/ai'
import GenLoader from '@/workspace/GenLoader'
import StudioToast from '@/workspace/StudioToast'
import { ZoomableImage } from '@/workspace/ImageZoom'
import { FormatPicker, QualityPicker, ResetButton, etaProgress } from '@/workspace/wizardKit'
import FeedbackModal, { type Feedback } from '@/workspace/FeedbackModal'
import { shouldAskFeedback } from '@/workspace/feedbackGate'

/* ───────── оформление (в стиле рабочей области) ───────── */
const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
const ACCENT = '#F5C800'
const FORMATS: Format[] = ['9:16', '3:4', '1:1', '4:5', '4:3', '16:9']
const RES = [{ id: '1k', label: '1К' }, { id: '2k', label: '2К' }, { id: '4k', label: '4К' }] as const
type Res = (typeof RES)[number]['id']
const RATIO_CSS: Record<Format, string> = { '9:16': '9/16', '3:4': '3/4', '1:1': '1/1', '4:5': '4/5', '4:3': '4/3', '16:9': '16/9' }
const LOADER_MSGS = [
  'Анализируем параметры модели…',
  'Изучаем характеристики товара…',
  'Подбираем позу и освещение…',
  'Примеряем изделие на модель…',
  'Финальная обработка снимка…',
]
const readFile = (file: File, cb: (url: string) => void) => { const r = new FileReader(); r.onload = () => cb(r.result as string); r.readAsDataURL(file) }

const STEP_DEF = [
  { n: 1, label: 'Фото', icon: Camera },
  { n: 2, label: 'Параметры', icon: SlidersHorizontal },
  { n: 3, label: 'Результат', icon: ImageIcon },
]

/* ───────── индикатор из 3 шагов ───────── */
function Steps({ step }: { step: number }) {
  const cur = Math.floor(step)
  return (
    <div className="relative mx-auto max-w-sm px-2">
      <div className="absolute left-[16.6%] right-[16.6%] top-5 sm:top-6 h-[3px] rounded bg-white/[0.08]" />
      <motion.div className="absolute left-[16.6%] top-5 sm:top-6 h-[3px] rounded" style={{ background: ACCENT }}
        initial={false} animate={{ width: `calc((100% - 33.2%) * ${(cur - 1) / (STEP_DEF.length - 1)})` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
      <div className="relative flex items-start">
        {STEP_DEF.map((sd) => {
          const done = sd.n < cur, active = sd.n === cur, Icon = sd.icon
          return (
            <div key={sd.n} className="flex-1 flex flex-col items-center gap-2">
              <motion.div animate={{ background: active || done ? ACCENT : '#242424', scale: active ? 1.1 : 1, boxShadow: active ? '0 0 0 5px rgba(245,200,0,0.12), 0 8px 22px rgba(245,200,0,0.22)' : '0 0 0 0 transparent' }}
                transition={{ duration: 0.35 }} className="w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center border"
                style={{ borderColor: active || done ? ACCENT : 'rgba(255,255,255,0.08)', color: active || done ? '#111' : 'rgba(255,255,255,0.5)' }}>
                <AnimatePresence mode="wait">
                  <motion.span key={done ? 'c' : 'i'} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                    {done ? <Check size={16} strokeWidth={3} /> : <Icon size={16} />}
                  </motion.span>
                </AnimatePresence>
              </motion.div>
              <span className={`text-[12px] font-semibold text-center ${active ? 'text-white' : 'text-white/40'}`}>{sd.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Badge({ icon: Icon, children }: { icon: typeof UserRound; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-2 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/[0.06] px-3.5 py-1.5 text-[11px] tracking-wider text-[#F5C800]"><Icon size={13} /> {children}</span>
}

/* ───────── зона загрузки одного фото ───────── */
function UploadZone({ icon: Icon, chip, title, subtitle, value, hint, onPick, onReset }: { icon: typeof UserRound; chip: string; title: string; subtitle: string; value: string | null; hint?: string; onPick: () => void; onReset: () => void }) {
  return (
    <div className="flex flex-col">
      {value ? (
        <motion.div initial={{ scale: 0.97, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative h-[300px] flex flex-col rounded-2xl border border-[#F5C800]/40 bg-[#242424] p-3">
          <span className="inline-block self-start text-[10px] tracking-wider text-white/55 bg-white/[0.05] border border-white/10 rounded-full px-3 py-1 mb-2">{chip}</span>
          <div className="relative flex-1 rounded-xl overflow-hidden bg-black/20">
            <img src={value} alt={chip} className="w-full h-full object-cover" />
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.15, type: 'spring', stiffness: 300 }} className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center"><Check size={13} strokeWidth={3} /></motion.div>
          </div>
          <ResetButton onClick={onReset} />
        </motion.div>
      ) : (
        <div onClick={onPick} className="group h-[300px] rounded-2xl border-2 border-dashed border-[#F5C800]/30 hover:border-[#F5C800]/60 bg-[#F5C800]/[0.03] hover:bg-[#F5C800]/[0.06] transition-colors flex flex-col items-center justify-center gap-3 text-center px-5 cursor-pointer">
          <Icon size={46} className="text-[#F5C800]/75" />
          <span className="text-[10px] tracking-wider text-white/55 bg-white/[0.05] border border-white/10 rounded-full px-3 py-1">{chip}</span>
          <h3 className="font-['Unbounded'] text-sm">{title}</h3>
          <p className="text-sm text-white/55">{subtitle}</p>
          <p className="text-[11px] text-white/25">JPG, PNG · до 20 МБ</p>
          <span className="mt-1 bg-[#F5C800] text-[#111] font-semibold text-[13px] px-5 py-2 rounded-lg">Выбрать фото</span>
        </div>
      )}
      {hint && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-white/45 leading-relaxed">
          <Info size={13} className="text-[#F5C800]/70 shrink-0 mt-0.5" /> {hint}
        </p>
      )}
    </div>
  )
}

export default function PhotoModel() {
  const navigate = useNavigate()
  const s = useStudio()
  const tool = getTool('tool-3')
  const generateCost = toolStages('tool-3').find((x) => x.id === 'generate')?.cost ?? 0

  const [step, setStep] = useState(1)
  const [spent, setSpent] = useState(0)  // суммарно списано звёзд за сессию
  const [modelPhoto, setModelPhoto] = useState<string | null>(null)
  const [productPhoto, setProductPhoto] = useState<string | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [analyzed, setAnalyzed] = useState(false) // этап 1 пройден → «Далее» доступна
  const [category, setCategory] = useState('')
  const [type, setType] = useState('')
  const [params, setParams] = useState<ProductSpec[]>([])           // обычные характеристики
  const [variants, setVariants] = useState<VariantSpec[]>([])       // характеристики с развёртыванием
  const [openVar, setOpenVar] = useState<Record<number, boolean>>({})
  const [newVar, setNewVar] = useState('')
  const [varBusy, setVarBusy] = useState(false)
  const [paramsLoading, setParamsLoading] = useState(false)
  const [format, setFormat] = useState<Format>('3:4')
  const [quality, setQuality] = useState<Res>('2k')
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [loaderMsg, setLoaderMsg] = useState(LOADER_MSGS[0])
  const [result, setResult] = useState<string | null>(null)
  const [rateVal, setRateVal] = useState<'up' | 'down' | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)

  const modelInput = useRef<HTMLInputElement>(null)
  const productInput = useRef<HTMLInputElement>(null)

  useEffect(() => { s.setTool('tool-3') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])

  // этап 1: «Начать анализ» — нейросеть по фото товара определяет тип и категорию (не авто)
  const detect = async () => {
    if (!productPhoto) return
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан — заполните вручную', icon: 'cpu' }); setAnalyzed(true); return }
    setDetecting(true)
    try {
      const d = await detectGeneral([productPhoto], { toolId: 'tool-3', stageId: 'detect', cost: 0, toolName: tool.name, kind: 'text' })
      setCategory(d.category); setType(d.type)
      s.setToast(d.type || d.category ? { text: 'AI распознал товар!', icon: 'sparkles' } : { text: 'Не удалось определить — заполните вручную', icon: 'cpu' })
    } catch { s.setToast({ text: 'Не удалось определить товар', icon: 'cpu' }) }
    finally { setDetecting(false); setAnalyzed(true) }
  }

  // загрузка фото НЕ запускает анализ автоматически
  const onModel = (f?: File | null) => { if (f) readFile(f, setModelPhoto) }
  const onProduct = (f?: File | null) => { if (!f) return; readFile(f, (url) => { setProductPhoto(url); setAnalyzed(false) }) }

  // этап 2: подробные характеристики — обычные (текст) + с вариантами (раскрываются)
  const ensureParams = async () => {
    if (params.length || variants.length || paramsLoading) return
    setParamsLoading(true)
    try {
      if (hasAIKey() && productPhoto) {
        const d = await analyzeModelSpecs([productPhoto], { category, type })
        if (d.specs.length) setParams(d.specs)
        if (d.variants.length) setVariants(d.variants)
      }
    } catch { /* ignore */ }
    finally {
      setParams((prev) => prev.length ? prev : [{ label: 'Материал', value: '' }, { label: 'Цвет', value: '' }, { label: 'Особенности', value: '' }])
      setVariants((prev) => prev.length ? prev : [{ label: 'Тип рукавов', value: 'Длинный', options: ['Короткий', 'Длинный', '3/4', 'Без рукавов'] }, { label: 'Посадка', value: 'Стандартная', options: ['Облегающая', 'Стандартная', 'Свободная', 'Оверсайз'] }])
      setParamsLoading(false)
    }
  }

  const goStep = (n: number) => { setStep(n); if (n === 2) ensureParams() }

  // пользователь добавляет характеристику с развёртыванием — нейросеть подбирает варианты
  const addVariant = async () => {
    const label = newVar.trim(); if (!label) return
    setVarBusy(true)
    let options: string[] = []
    try { if (hasAIKey()) options = await suggestVariantOptions(label, { type }) } catch { /* ignore */ }
    if (!options.length) options = ['Вариант 1', 'Вариант 2', 'Вариант 3']
    const idx = variants.length
    setVariants((prev) => [...prev, { label, value: options[0], options }])
    setOpenVar((o) => ({ ...o, [idx]: true })); setNewVar(''); setVarBusy(false)
  }
  const setVarValue = (i: number, val: string) => setVariants((prev) => prev.map((v, idx) => idx === i ? { ...v, value: val } : v))
  const removeVariant = (i: number) => setVariants((prev) => prev.filter((_, idx) => idx !== i))

  const runGeneration = async (rebuild = false, fb?: Feedback) => {
    if (generateCost > 0 && s.balance + s.subLeft < generateCost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    setLoading(true); setProgress(0); setLoaderMsg(LOADER_MSGS[0]); setRateVal(null)
    const t0 = performance.now(); const pi = window.setInterval(() => setProgress(etaProgress((performance.now() - t0) / 1000, 24)), 150)
    let mi2 = 0; const mi = window.setInterval(() => { mi2 = Math.min(mi2 + 1, LOADER_MSGS.length - 1); setLoaderMsg(LOADER_MSGS[mi2]) }, 1400)

    const subj = type || category || 'товар'
    const specClause = params.filter((p) => p.value.trim()).length ? ` Характеристики: ${params.filter((p) => p.value.trim()).map((p) => `${p.label}: ${p.value}`).join(', ')}.` : ''
    const variantClause = variants.length ? ` Параметры изделия: ${variants.map((v) => `${v.label}: ${v.value}`).join('; ')}.` : ''
    // единый режим (кнопки «Копия/Вдохновиться» убраны): точная примерка на этого человека
    const modeClause = 'Аккуратно и реалистично надень изделие со второго фото на человека с первого фото: точная посадка, естественные складки ткани, без эффекта грубой вставки. Остальную одежду, позу, лицо и фон человека НЕ меняй.'
    const fbClause = fb && (fb.aspects.length || fb.comment)
      ? ` ВАЖНО, исправь по замечаниям пользователя: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.`
      : ''
    const prompt = `Первое изображение — фото человека (модель). Второе изображение — фото товара (${subj}). ${modeClause}${specClause}${variantClause} Профессиональная студийная фотосессия, мягкий свет, фотореализм, корректные пропорции и цвет, без артефактов и текста. Соотношение сторон ${format}.${fbClause}`

    let out: string | null = null
    try {
      if (!hasAIKey() || !modelPhoto || !productPhoto) throw new Error('NO_KEY')
      out = await generateImage(prompt, [modelPhoto, productPhoto], { toolId: 'tool-3', stageId: 'generate', cost: generateCost, toolName: tool.name, kind: 'image' }, { quality })
      if (generateCost > 0) setSpent((v) => v + generateCost)
    } catch {
      out = modelPhoto || productPhoto
      if (!hasAIKey()) s.setToast({ text: 'AI-ключ не задан — показано исходное фото', icon: 'cpu' })
    } finally {
      window.clearInterval(pi); window.clearInterval(mi); setProgress(100)
      setResult(out)
      if (out) { const id = s.addGeneration({ toolId: 'tool-3', toolName: tool.name, kind: 'image', image: out }); setGenId(id) }
      setTimeout(() => { setLoading(false); setStep(3); s.setToast({ text: rebuild ? 'Готов новый вариант!' : 'Фотосессия готова!', icon: 'sparkles' }) }, 350)
    }
  }

  const like = () => { setRateVal('up'); if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) }
  const dislike = () => {
    setRateVal('down')
    if (shouldAskFeedback()) setFeedbackOpen(true)
    else { s.setToast({ text: 'Генерируем новый вариант…', icon: 'refresh-cw' }); setTimeout(() => runGeneration(true), 400) }
  }
  const submitFeedback = (fb: Feedback) => { setFeedbackOpen(false); setRateVal('down'); s.setToast({ text: 'Учитываем правки, генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => runGeneration(true, fb), 400) }

  const download = () => { if (!result) return; const a = document.createElement('a'); a.href = result; a.download = 'airoom-model.png'; a.click() }
  const startOver = () => {
    setStep(1); setSpent(0); setModelPhoto(null); setProductPhoto(null); setDetecting(false); setAnalyzed(false)
    setCategory(''); setType(''); setParams([]); setVariants([]); setOpenVar({}); setNewVar(''); setFormat('3:4'); setQuality('2k'); setResult(null); setRateVal(null); setGenId(null)
    if (modelInput.current) modelInput.current.value = ''
    if (productInput.current) productInput.current.value = ''
    s.setToast({ text: 'Готово к новой фотосессии!', icon: 'refresh-cw' })
  }

  const bothLoaded = !!modelPhoto && !!productPhoto

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 left-[15%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.07), transparent 70%)' }} />
      <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.4, 0.7, 0.4] }} transition={{ duration: 11, repeat: Infinity, delay: 1 }} className="pointer-events-none absolute bottom-0 right-[5%] w-[480px] h-[480px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.05), transparent 70%)' }} />

      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5"><PageBack /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} />

        <div className="mt-10">
          <AnimatePresence mode="wait">
            {/* ───────── ШАГ 1 ───────── */}
            {step === 1 && (
              <motion.div key="s1" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-7">
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Загрузите фото модели и товара</h2>
                  <p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Нейросеть оденет вашу вещь на выбранную модель без съёмки и студии</p>
                </div>

                <div className="grid sm:grid-cols-2 gap-4 items-start">
                  <UploadZone icon={UserRound} chip="ФОТО МОДЕЛИ" title="Загрузите фото человека" subtitle="На кого хотите «одеть» товар" value={modelPhoto} onPick={() => modelInput.current?.click()} onReset={() => setModelPhoto(null)} />
                  <UploadZone icon={Package} chip="ФОТО ТОВАРА" title="Загрузите фото вашего товара" subtitle="Одежда, обувь или аксессуар" hint="Предоставляйте фото в оригинальном качестве, не на модели — например, на вешалке." value={productPhoto} onPick={() => productInput.current?.click()} onReset={() => { setProductPhoto(null); setAnalyzed(false); setCategory(''); setType(''); setParams([]); setVariants([]) }} />
                </div>
                <input ref={modelInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onModel(e.target.files?.[0]); e.target.value = '' }} />
                <input ref={productInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onProduct(e.target.files?.[0]); e.target.value = '' }} />

                {/* режим один: точная примерка — внешность, поза и фон модели сохраняются */}

                {/* AI распознавание товара */}
                <AnimatePresence>
                  {productPhoto && (
                    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-7 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                      <div className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-white/55 font-medium">
                        {detecting ? <><Loader2 size={14} className="text-[#F5C800] animate-spin" /> AI определяет товар</> : <><CheckCircle2 size={14} className="text-[#F5C800]" /> AI определил товар</>}
                      </div>
                      <div className="grid grid-cols-2 gap-3 mt-4">
                        <div><label className="block text-[11px] text-white/45 mb-1.5">Категория товара</label><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={detecting ? 'Анализируем…' : 'Категория'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                        <div><label className="block text-[11px] text-white/45 mb-1.5">Тип изделия</label><input value={type} onChange={(e) => setType(e.target.value)} placeholder={detecting ? 'Анализируем…' : 'Тип'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                      </div>
                      <p className="text-[11px] text-white/25 text-center mt-3">Определено автоматически — отредактируйте при необходимости</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {(modelPhoto || productPhoto) && (
                  <div className="mt-8">
                    <div className="flex gap-3">
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!productPhoto || detecting} onClick={detect}
                        className="flex-1 flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={analyzed ? { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.8)' } : { background: '#F5C800', color: '#111' }}>
                        {detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : analyzed ? <><RotateCw size={16} /> Анализировать заново</> : <><Sparkles size={16} /> Начать анализ</>}
                      </motion.button>
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!bothLoaded || !analyzed || detecting} onClick={() => goStep(2)}
                        className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={bothLoaded && analyzed && !detecting ? { background: '#F5C800', color: '#111' } : { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.5)' }}>
                        Далее <ArrowRight size={16} />
                      </motion.button>
                    </div>
                    <p className="text-[11px] text-white/35 mt-2">{!productPhoto ? 'Загрузите фото товара, чтобы начать анализ.' : !analyzed ? 'Анализ определит товар (бесплатно). Затем загрузите фото модели и нажмите «Далее».' : !bothLoaded ? 'Загрузите фото модели, чтобы продолжить.' : 'Можно переходить «Далее».'}</p>
                  </div>
                )}
              </motion.div>
            )}

            {/* ───────── ШАГ 2 ───────── */}
            {step === 2 && (
              <motion.div key="s2" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={Cpu}>AI АНАЛИЗИРУЕТ ТОВАР</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Параметры модели и товара</h2>
                  <p className="text-white/50 text-sm mt-2 max-w-lg mx-auto">AI извлёк все детали — чем точнее данные, тем реалистичнее результат</p>
                </div>

                <h3 className="text-sm font-semibold">Обычные характеристики</h3>
                <p className="text-xs text-white/50 mt-1 mb-4">AI определил ключевые параметры для точной примерки</p>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(paramsLoading || detecting) && params.length === 0
                    ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="rounded-xl bg-white/[0.04] h-[72px] animate-pulse" />)
                    : params.map((sp, i) => (
                      <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="rounded-xl border border-white/[0.08] bg-[#242424] p-3">
                        <label className="block text-[11px] uppercase tracking-wider text-white/45 mb-1.5">{sp.label}</label>
                        <input value={sp.value} onChange={(e) => setParams((prev) => prev.map((x, idx) => idx === i ? { ...x, value: e.target.value } : x))} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#F5C800]/50" />
                      </motion.div>
                    ))}
                </div>
                <p className="text-[11px] text-white/25 text-center mt-4">Эти данные передаются нейросети для точного воссоздания товара на модели</p>

                {/* характеристики с развёртыванием — влияют на то, как изделие сядет на модель */}
                <div className="mt-8 pt-8 border-t border-white/[0.08]">
                  <h3 className="text-sm font-semibold">Параметры с выбором</h3>
                  <p className="text-xs text-white/50 mt-1 mb-4">Раскройте блок и выберите вариант. Можно добавить свой параметр — нейросеть подберёт значения</p>
                  <div className="space-y-2.5">
                    {(paramsLoading && variants.length === 0)
                      ? Array.from({ length: 2 }).map((_, i) => <div key={i} className="rounded-xl bg-white/[0.04] h-[48px] animate-pulse" />)
                      : variants.map((v, i) => {
                        const open = !!openVar[i]
                        return (
                          <div key={i} className="rounded-xl border border-white/[0.08] bg-[#242424] overflow-hidden">
                            <button onClick={() => setOpenVar((o) => ({ ...o, [i]: !o[i] }))} className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-left">
                              <span className="text-sm"><span className="text-white/55">{v.label}:</span> <span className="font-semibold text-[#F5C800]">{v.value || '—'}</span></span>
                              <span className="flex items-center gap-1 shrink-0">
                                <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); removeVariant(i) }} className="w-6 h-6 rounded-md flex items-center justify-center text-white/30 hover:text-[#EF4444] transition-colors"><X size={13} /></span>
                                <ChevronDown size={15} className={`text-white/45 transition-transform ${open ? 'rotate-180' : ''}`} />
                              </span>
                            </button>
                            <AnimatePresence initial={false}>
                              {open && (
                                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                                  <div className="px-3.5 pb-3.5 flex flex-wrap gap-2">
                                    {v.options.map((o) => (
                                      <button key={o} onClick={() => setVarValue(i, o)} className="px-3 py-1.5 rounded-lg border text-[12.5px] font-medium transition-colors" style={{ borderColor: v.value === o ? ACCENT : 'rgba(255,255,255,0.1)', color: v.value === o ? ACCENT : 'rgba(255,255,255,0.7)', background: v.value === o ? 'rgba(245,200,0,0.1)' : '#2e2e2e' }}>{o}</button>
                                    ))}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        )
                      })}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <input value={newVar} onChange={(e) => setNewVar(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addVariant()} placeholder="Добавить характеристику (напр. «Вырез»)" className="flex-1 bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50 placeholder:text-white/30" />
                    <button onClick={addVariant} disabled={!newVar.trim() || varBusy} className="flex items-center gap-1.5 rounded-lg border border-[#F5C800]/30 text-[#F5C800] px-3.5 py-2.5 text-[13px] font-semibold hover:bg-[#F5C800]/[0.06] disabled:opacity-40 transition-colors">{varBusy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Добавить</button>
                  </div>
                </div>

                <div className="mt-8 pt-8 border-t border-white/[0.08]">
                  <span className="block text-[12px] uppercase tracking-wider text-white/55 mb-3">Формат кадра</span>
                  <FormatPicker value={format} onChange={setFormat} formats={FORMATS} />
                </div>
                <div className="mt-6">
                  <span className="block text-[12px] uppercase tracking-wider text-white/55 mb-3">Разрешение</span>
                  <QualityPicker value={quality} onChange={setQuality} />
                </div>

                <div className="flex justify-between mt-12">
                  <button onClick={() => goStep(1)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-6 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} onClick={() => runGeneration(false)} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-7 py-3.5 rounded-xl">Создать фото{generateCost > 0 ? ` · ${generateCost} ★` : ''} <Wand2 size={16} /></motion.button>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 3 ───────── */}
            {step === 3 && (
              <motion.div key="s3" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                <div className="text-center mb-7"><Badge icon={CheckCircle2}>ГОТОВО</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Ваша фотосессия готова</h2>
                  {spent > 0 && <p className="text-white/50 text-[13px] mt-2.5 inline-flex items-center justify-center gap-1.5">Списано: <span className="text-[#F5C800] font-bold font-['Unbounded']">{spent} ★</span></p>}
                </div>

                <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative mx-auto rounded-2xl overflow-hidden border border-white/[0.08] bg-[#242424] shadow-2xl" style={{ maxWidth: 460, aspectRatio: RATIO_CSS[format] }}>
                  <div className="absolute top-3.5 left-3.5 z-10 flex items-center gap-1.5 rounded-lg bg-[#F5C800]/15 border border-[#F5C800]/25 px-2.5 py-1 text-[10px] tracking-wider text-[#F5C800] font-medium"><Sparkles size={11} /> AI STUDIO</div>
                  {result ? <ZoomableImage src={result} alt="Результат фотосессии" /> : <div className="w-full h-full flex items-center justify-center text-white/30"><ImageIcon size={30} /></div>}
                </motion.div>

                <div className="flex flex-col items-center gap-3 mt-6">
                  <span className="text-sm text-white/55">Как вам результат?</span>
                  <div className="flex gap-3">
                    <button onClick={like} className="flex items-center gap-2 rounded-xl border px-6 py-3 text-sm font-semibold transition-colors" style={{ borderColor: rateVal === 'up' ? ACCENT : 'rgba(245,200,0,0.3)', color: ACCENT, background: rateVal === 'up' ? 'rgba(245,200,0,0.22)' : 'rgba(245,200,0,0.1)' }}><ThumbsUp size={15} className={rateVal === 'up' ? 'fill-[#F5C800]' : ''} /> Нравится</button>
                    <button onClick={dislike} className="flex items-center gap-2 rounded-xl border px-6 py-3 text-sm transition-colors" style={{ borderColor: rateVal === 'down' ? ACCENT : 'rgba(255,255,255,0.1)', color: rateVal === 'down' ? ACCENT : 'rgba(255,255,255,0.7)' }}><ThumbsDown size={15} /> Не нравится</button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 mt-5">
                  <button onClick={download} className="flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-[13px] py-3.5 rounded-xl hover:bg-[#e0b400] transition-colors"><Download size={16} /> Скачать фото</button>
                  <button onClick={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm py-3.5 rounded-xl hover:border-white/20"><Share2 size={16} /> Поделиться</button>
                </div>

                <div className="flex flex-wrap gap-3 justify-center mt-5">
                  <button onClick={startOver} className="flex items-center gap-2 rounded-xl border border-[#F5C800]/30 px-7 py-3 text-sm font-semibold text-[#F5C800] hover:bg-[#F5C800]/[0.06] transition-colors"><Plus size={15} /> Создать ещё</button>
                  <button onClick={() => navigate('/app')} className="flex items-center gap-2 rounded-xl border border-white/10 px-7 py-3 text-sm text-white/70 hover:border-white/20 hover:text-white transition-colors"><Home size={15} /> На страницу выбора</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* ───────── полноэкранный лоадер ───────── */}
      <AnimatePresence>
        {loading && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[2000] bg-[#1c1c1c] flex flex-col items-center justify-center gap-6 px-8" style={GRID_BG}>
            <GenLoader />
            <h3 className="font-['Unbounded'] font-bold text-xl sm:text-2xl text-center">Создаём вашу фотосессию…</h3>
            <div className="w-72 max-w-full">
              <div className="flex items-end justify-between mb-2 gap-3">
                <AnimatePresence mode="wait"><motion.span key={loaderMsg} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="text-white/50 text-[13px]">{loaderMsg}</motion.span></AnimatePresence>
                <span className="text-[#F5C800] font-['Unbounded'] font-bold text-lg leading-none tabular-nums shrink-0">{Math.round(progress)}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><motion.div className="h-full bg-[#F5C800]" animate={{ width: `${progress}%` }} transition={{ ease: 'easeOut' }} /></div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} onSubmit={submitFeedback} />
      <StudioToast />
    </div>
  )
}
