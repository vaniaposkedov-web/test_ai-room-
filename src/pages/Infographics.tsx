import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Images, SlidersHorizontal, Image as ImageIcon, Check, UploadCloud, ImagePlus, Copy, Sparkles,
  ArrowRight, ArrowLeft, Download, Share2, Plus, ThumbsUp, ThumbsDown, Loader2, FileText, Wand2, Lightbulb,
  RotateCw, AlertTriangle, Maximize2, X,
} from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, buildSystem, toolStages, formatPhrase, fillGenPrompt } from '@/workspace/tools'
import { FormatPicker, QualityPicker, LangPicker, etaProgress, upscaleToRes, useImageDrop } from '@/workspace/wizardKit'
import { detectGeneral, analyzeDetailed, infographicIdea, generateImage, generateText, analyzeReference, suggestVariantOptions, hasAIKey, langClause, type Lang } from '@/lib/ai'
import GenVisual, { playPhases, type GenVisualState, type PhaseTimeline } from '@/workspace/GenVisual'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import ImageZoom from '@/workspace/ImageZoom'
import FeedbackModal, { type Feedback } from '@/workspace/FeedbackModal'
import { shouldAskFeedback } from '@/workspace/feedbackGate'

const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
const ACCENT = '#F5C800'
const RATIO: Record<Format, number> = { '9:16': 9 / 16, '3:4': 3 / 4, '1:1': 1, '4:3': 4 / 3, '4:5': 4 / 5, '16:9': 16 / 9 }
const RESPX: Record<string, number> = { '1k': 1024, '2k': 2048, '4k': 3840 }
const LOADER_MSGS = [
  'Анализируем композицию и параметры товара…',
  'Выравниваем студийный свет…',
  'Подбираем палитру под референс…',
  'Нейросеть генерирует изображение…',
  'Финальное улучшение детализации…',
]
const AI_IDEA_LIMIT = 5 // лимит прокрутки «AI идея» за сессию

const STEP_DEF = [
  { n: 1, label: 'Фото товара', icon: Images },
  { n: 2, label: 'Параметры', icon: SlidersHorizontal },
  { n: 3, label: 'Результат', icon: ImageIcon },
]

/* ── красивый индикатор шагов ── */
function Steps({ step }: { step: number }) {
  const cur = Math.floor(step)
  return (
    <div className="relative max-w-sm mx-auto px-5">
      <div className="absolute left-10 right-10 top-6 h-[3px] rounded bg-white/[0.08]" />
      <motion.div className="absolute left-10 top-6 h-[3px] rounded" style={{ background: ACCENT }}
        initial={false} animate={{ width: `calc((100% - 80px) * ${(cur - 1) / (STEP_DEF.length - 1)})` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
      <div className="relative flex items-start justify-between">
        {STEP_DEF.map((s) => {
          const done = s.n < cur
          const active = s.n === cur
          const Icon = s.icon
          return (
            <div key={s.n} className="flex flex-col items-center gap-2 w-20">
              <motion.div
                animate={{
                  background: active || done ? ACCENT : '#242424',
                  scale: active ? 1.12 : 1,
                  boxShadow: active ? '0 0 0 6px rgba(245,200,0,0.12), 0 8px 24px rgba(245,200,0,0.25)' : '0 0 0 0 transparent',
                }}
                transition={{ duration: 0.35 }}
                className="w-12 h-12 rounded-full flex items-center justify-center border"
                style={{ borderColor: active || done ? ACCENT : 'rgba(255,255,255,0.08)', color: active || done ? '#111' : 'rgba(255,255,255,0.5)' }}
              >
                <AnimatePresence mode="wait">
                  <motion.span key={done ? 'c' : 'i'} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                    {done ? <Check size={18} strokeWidth={3} /> : <Icon size={18} />}
                  </motion.span>
                </AnimatePresence>
              </motion.div>
              <span className={`text-[12px] font-semibold text-center leading-tight ${active ? 'text-white' : 'text-white/40'}`}>{s.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function readFile(file: File, cb: (url: string) => void) {
  const r = new FileReader(); r.onload = () => cb(r.result as string); r.readAsDataURL(file)
}

/* Ужать большое фото перед отправкой в ИИ: огромный base64 раздувает запрос (и бил по лимиту тела),
   а vision-модели всё равно работают на ~1024px. Маленькие фото не трогаем. */
async function downscaleImage(dataUrl: string, maxLong = 1600): Promise<string> {
  try {
    const img = new Image()
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('img')); img.src = dataUrl })
    const long = Math.max(img.width, img.height)
    if (!long || long <= maxLong) return dataUrl
    const k = maxLong / long
    const W = Math.round(img.width * k), H = Math.round(img.height * k)
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const ctx = cv.getContext('2d')!; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, W, H)
    return cv.toDataURL('image/jpeg', 0.9)
  } catch { return dataUrl }
}

export default function Infographics() {
  const navigate = useNavigate()
  const s = useStudio()
  const tool = getTool(s.tool)
  const stages = toolStages(s.tool)
  const prepareCost = stages.find((x) => x.id === 'prepare')?.cost ?? 0
  const generateCost = stages.find((x) => x.id === 'generate')?.cost ?? 0
  const [step, setStep] = useState(1)
  const [spent, setSpent] = useState(0)      // суммарно списано звёзд за сессию
  const [analyzedKey, setAnalyzedKey] = useState('') // снимок данных, по которым собраны характеристики (пусто = ещё не собирали)
  const [analyzed, setAnalyzed] = useState(false) // этап 1 (тип/категория) пройден → «Далее» доступна
  const [detecting, setDetecting] = useState(false)
  const [analyzing, setAnalyzing] = useState(false) // 2-й проход: подробные параметры
  const [ideaLoading, setIdeaLoading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [loaderMsg, setLoaderMsg] = useState(LOADER_MSGS[0])
  const [visual, setVisual] = useState<GenVisualState>({ phase: 'render' }) // визуализация работы в лоадере
  const [feedback, setFeedback] = useState<'like' | 'dislike' | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [resultText, setResultText] = useState<string | null>(null)
  const [lastGenId, setLastGenId] = useState<string | null>(null)
  const [zoom, setZoom] = useState<string | null>(null) // открытое на полный экран фото
  const [ideaUses, setIdeaUses] = useState(0)            // лимит прокрутки «AI идея»
  const [lang, setLang] = useState<Lang>('ru')           // язык контента инфографики

  const productInput = useRef<HTMLInputElement>(null)
  const refInput = useRef<HTMLInputElement>(null)

  /* AI-варианты значения характеристики — как в «Полной карточке»: клик по полю «Значение» →
     3 предложения от нейросети. Кэш по названию — повторный клик не дёргает AI.
     Антифрод: клиентский лимит 15/сессия (guardFree) + серверный дневной лимит стадии options. */
  const [suggestIdx, setSuggestIdx] = useState<number | null>(null)
  const [suggestCache, setSuggestCache] = useState<Record<string, string[]>>({})
  const [suggestLoading, setSuggestLoading] = useState(false)
  const openSuggest = async (i: number) => {
    setSuggestIdx(i)
    const label = s.specs[i]?.label.trim()
    if (!label || suggestCache[label] || !hasAIKey()) return
    setSuggestLoading(true)
    try {
      const opts = await suggestVariantOptions(label, { type: s.type || s.category }, { toolId: s.tool, stageId: 'options', cost: 0, toolName: tool.name, kind: 'text' })
      setSuggestCache((p) => ({ ...p, [label]: opts.slice(0, 3) }))
    } catch { /* сбой/лимит — кэш не пишем, следующий клик попробует снова */ }
    finally { setSuggestLoading(false) }
  }

  useEffect(() => { if (!s.tool) navigate('/app') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step]) // шаг сменился — наверх
  // этапы не кэшируем: при уходе со страницы сбрасываем редактор (студийный стор)
  useEffect(() => () => { useStudio.getState().resetEditor() }, [])

  // Этап 1: анализ ТОЛЬКО фото товара → категория и тип (запускается кнопкой «Начать анализ», не авто).
  // Референс на этом этапе не анализируется — он сохраняется для генерации (этап 3).
  const detect = async (dataUrl: string) => {
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан — заполните вручную', icon: 'cpu' }); return }
    setDetecting(true)
    try {
      const d = await detectGeneral([dataUrl].filter(Boolean) as string[], { toolId: s.tool, stageId: 'detect', cost: 0, toolName: tool.name, kind: 'text' })
      s.setCategory(d.category); s.setType(d.type)
      s.setToast(d.category || d.type ? { text: 'AI определил товар!', icon: 'sparkles' } : { text: 'Не удалось определить — заполните вручную', icon: 'cpu' })
    } catch { s.setToast({ text: 'Не удалось определить товар', icon: 'cpu' }) }
    finally { setDetecting(false); setAnalyzed(true) }
  }

  // Загрузка фото НЕ запускает анализ автоматически — только сохраняет (с ужатием).
  const onProduct = (f?: File | null) => f && readFile(f, async (url) => { s.setProductImage(await downscaleImage(url)); setAnalyzed(false) })
  const onRef = (f?: File | null) => f && readFile(f, async (url) => s.setRefImage(await downscaleImage(url)))
  const productDrop = useImageDrop((f) => onProduct(f), !!s.productImage)
  const refDrop = useImageDrop((f) => onRef(f), !!s.refImage)

  const aiIdea = async () => {
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан', icon: 'cpu' }); return }
    if (ideaUses >= AI_IDEA_LIMIT) { s.setToast({ text: `Лимит AI-идей исчерпан (${AI_IDEA_LIMIT} на сессию)`, icon: 'cpu' }); return }
    setIdeaLoading(true)
    try {
      const t = await infographicIdea(s.category, s.type, undefined, lang)
      // пустой ответ (или отброшенный JSON-огрызок) — в поле не пишем, честно сообщаем
      if (t) { s.setInfographicText(t); setIdeaUses((n) => n + 1); s.setToast({ text: 'AI предложил текст', icon: 'sparkles' }) }
      else s.setToast({ text: 'Не удалось сгенерировать — попробуйте ещё раз', icon: 'cpu' })
    } catch { s.setToast({ text: 'Не удалось сгенерировать', icon: 'cpu' }) } finally { setIdeaLoading(false) }
  }

  // запасная склейка на canvas, если image-генерация недоступна
  const compose = async (): Promise<string | null> => {
    const src = s.productImage; if (!src) return null
    const ratio = RATIO[s.format]; const long = RESPX[s.resolution]
    let W: number, H: number
    if (ratio < 1) { H = long; W = Math.round(H * ratio) } else { W = long; H = Math.round(W / ratio) }
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const ctx = cv.getContext('2d')!; ctx.fillStyle = '#1c1c1c'; ctx.fillRect(0, 0, W, H)
    const img = new Image()
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('img')); img.src = src })
    const r = Math.max(W / img.width, H / img.height); const dw = img.width * r, dh = img.height * r
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
    const g = ctx.createLinearGradient(0, H, 0, H * 0.45); g.addColorStop(0, 'rgba(0,0,0,0.88)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
    const sc = W / 900; const pad = 56 * sc
    if (s.type) { ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(34 * sc)}px Unbounded, Inter, sans-serif`; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8 * sc; ctx.textBaseline = 'top'; ctx.fillText(s.type.slice(0, 26), pad, pad); ctx.shadowBlur = 0 }
    const lines = s.infographicText.split('\n').map((l) => l.replace(/^[✦•\-\s]+/, '').trim()).filter(Boolean).slice(0, 5)
    const fs = Math.round(26 * sc); const lh = fs * 1.7; let y = H - pad - lines.length * lh
    lines.forEach((line) => { ctx.fillStyle = ACCENT; ctx.beginPath(); ctx.arc(pad + fs * 0.35, y + fs * 0.6, fs * 0.28, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = `600 ${fs}px Onest, Inter, sans-serif`; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 6 * sc; ctx.textBaseline = 'top'; ctx.fillText(line.slice(0, 40), pad + fs * 1.1, y + fs * 0.12); ctx.shadowBlur = 0; y += lh })
    return cv.toDataURL('image/png')
  }

  /* снимок входных данных пасса-2: если он изменился (категория/тип/пожелания),
     характеристики надо пересобрать (перезалив) — иначе остаются прежними */
  const detailKey = () => [s.category, s.type, s.wishes].map((x) => (x || '').trim()).join('|')
  const needsReanalyze = analyzedKey !== detailKey()

  // Этап 2: подробный разбор ТОВАРА (Photo 1) → характеристики/преимущества. Референс не анализируется.
  const runDetailed = async () => {
    if (!hasAIKey()) return
    setAnalyzing(true)
    try {
      const d = await analyzeDetailed([s.productImage].filter(Boolean) as string[], { category: s.category, type: s.type, wishes: s.wishes }, { toolId: s.tool, stageId: 'detail', cost: prepareCost, toolName: tool.name, kind: 'text' }, lang)
      if (prepareCost > 0) setSpent((v) => v + prepareCost) // сервер списал этап «подготовка» (за каждый прогон)
      setAnalyzedKey(detailKey())                            // зафиксировали данные, по которым собраны характеристики
      if (d.specs.length) s.setSpecs(d.specs)
      const adv = d.advantages.length ? d.advantages.map((a) => `✦ ${a}`).join('\n') : ''
      if (adv) s.setInfographicText(adv)
      s.setToast({ text: 'AI подготовил подробные параметры', icon: 'sparkles' })
    } catch { s.setToast({ text: 'Не удалось получить параметры — заполните вручную', icon: 'cpu' }) }
    finally { setAnalyzing(false) }
  }

  // «Далее»: анализируем (с перезаливом), только если данные изменились с прошлого прохода
  const goToParams = async () => {
    if (needsReanalyze) {
      if (prepareCost > 0 && s.balance + s.subLeft < prepareCost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
      setStep(2)
      await runDetailed()   // анализ + списание этапа «подготовка» — на сервере, только при успехе
      return
    }
    setStep(2)
  }

  const runGeneration = async (fb?: Feedback) => {
    if (generateCost > 0 && s.balance + s.subLeft < generateCost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!s.beginBgGen(s.tool, tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    setStep(2.5); setLoading(true); setProgress(0); setFeedback(null); setResultText(null)
    const t0 = performance.now(); const pi = window.setInterval(() => setProgress(etaProgress((performance.now() - t0) / 1000, 24)), 150)
    let mi2 = 0; setLoaderMsg(LOADER_MSGS[0]); const mi = window.setInterval(() => { mi2 = Math.min(mi2 + 1, LOADER_MSGS.length - 1); setLoaderMsg(LOADER_MSGS[mi2]) }, 1300)
    // фазы визуализации идут авто-таймлайном (analyze→palette→prompt→compose→render)
    const tl: PhaseTimeline = playPhases(setVisual, { inspect: s.refImage || s.productImage, render: s.productImage, eta: 24 })
    // Два запроса в нейросеть: №1 — промт «Анализ» из админки + фото референса (если загружен) →
    // ответ нейросети становится ПРОМТОМ генерации; №2 — этот промт + данные всех этапов +
    // фото товара → итоговое изображение. Референс в генерацию изображением не уходит.
    const hasRef = !!s.refImage
    const ctx = { type: s.type, category: s.category, specs: s.specs, text: s.infographicText, format: s.format, styleMode: s.styleMode, hasRef }
      // ---------------------------------------------------------
    // 🚀 НОВЫЙ БЛОК: СОБИРАЕМ ДАННЫЕ ДО ОТПРАВКИ В НЕЙРОСЕТЬ
    // ---------------------------------------------------------
    const advList = s.infographicText.split('\n').map((l) => l.replace(/^[✦•\-\s]+/, '').trim()).filter(Boolean)
    const LANG_EN: Record<string, string> = { ru: 'Russian (русский)', en: 'English', zh: 'Chinese (中文)', fr: 'French (français)' }
    const colorSpec = s.specs.find((x) => /цвет|color/i.test(x.label) && x.value)
    
    const payload = {
      type: s.type || s.category,
      category: s.category,
      specs: s.specs.filter((x) => x.label && x.value).map((x) => `${x.label}: ${x.value}`).join(', '),
      advantages: advList.join('; '),
      wishes: s.wishes.trim(),
      tagline: s.wishes.trim(), // в дефолтном промте плейсхолдер {tagline} = поле «Дополнить/уточнить»
      format: formatPhrase(s.format), // фраза уже начинается с «3:4 — …», без дубля соотношения
      resolution: s.resolution.toUpperCase(),
      lang: LANG_EN[lang] || LANG_EN.ru,
      color: colorSpec?.value || '',
    }

    let basePrompt = ''
    let isFromAi = false // Флаг: успешно ли отработала нейросеть анализа
    
    try { 
      // ПЕРЕДАЕМ payload В ФУНКЦИЮ АНАЛИЗА
      basePrompt = await analyzeReference(s.refImage, s.tool, undefined, { guard: false, payload }) 
      if (basePrompt) isFromAi = true
    } catch { 
      /* анализ не удался — соберём промт по резервному шаблону */ 
    }
    
    if (!basePrompt) basePrompt = buildPrompt(s.tool, ctx)
    if (basePrompt) tl.setPrompt(basePrompt) // фаза «промт» покажет реальный текст
    
    // ЕСЛИ АНАЛИЗ ПРОШЕЛ УСПЕШНО -> берем его чистый ответ (без системного костыля с DATA-хвостом)
    // ЕСЛИ УПАЛ -> используем старый костыль (fillGenPrompt) для дефолтного шаблона
    const finalPrompt = isFromAi ? basePrompt : fillGenPrompt(basePrompt, payload)
    // ---------------------------------------------------------
    // КОНЕЦ НОВОГО БЛОКА
    // ---------------------------------------------------------
    const fbClause = fb && (fb.aspects.length || fb.comment) ? ` ВАЖНО, исправь по замечаниям пользователя: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    let outImage: string | null = null
    let outText: string | null = null
    try {
      if (!hasAIKey()) throw new Error('NO_KEY')
      if (tool.kind === 'image') {
        const inputs = s.productImage ? [s.productImage] : [] // в генерацию уходит ТОЛЬКО фото товара
        outImage = await generateImage(finalPrompt + fbClause, inputs, { toolId: s.tool, stageId: 'generate', cost: generateCost, toolName: tool.name, kind: 'image' }, { quality: s.resolution })
        s.setResultImage(outImage); setResultText(null)
      } else {
        const wishClause = s.wishes.trim() ? ` Учитывай пожелания пользователя: ${s.wishes.trim()}.` : ''
        outText = await generateText(buildSystem(s.tool) + langClause(lang), buildPrompt(s.tool, ctx) + wishClause + fbClause, { maxTokens: 600, bill: { toolId: s.tool, stageId: 'generate', cost: generateCost, toolName: tool.name, kind: 'text' } })
        setResultText(outText); s.setResultImage(null)
      }
      if (generateCost > 0) setSpent((v) => v + generateCost)
    } catch {
      if (tool.kind === 'image') { outImage = await compose().catch(() => null); s.setResultImage(outImage); if (!outImage) s.setToast({ text: 'Не удалось сгенерировать', icon: 'cpu' }) }
      else { s.setToast({ text: 'Не удалось сгенерировать текст', icon: 'cpu' }) }
    } finally {
      tl.stop(); window.clearInterval(pi); window.clearInterval(mi); setProgress(100)
      if (outImage || outText) {
        const id = s.addGeneration({ toolId: s.tool, toolName: tool.name, kind: tool.kind, image: outImage ?? undefined, text: outText ?? undefined, meta: { format: s.format, quality: s.resolution, lang } })
        setLastGenId(id)
      }
      s.endBgGen(!!(outImage || outText))
      setLoading(false); setStep(3); s.setToast({ text: 'Готово!', icon: 'sparkles' })
    }
  }

  const startOver = () => { s.resetEditor(); setResultText(null); setStep(1); setFeedback(null); setSpent(0); setAnalyzedKey(''); setAnalyzed(false); setIdeaUses(0); if (productInput.current) productInput.current.value = ''; if (refInput.current) refInput.current.value = '' }
  const download = async () => {
    if (!s.resultImage) return
    let url = s.resultImage
    try { url = await upscaleToRes(s.resultImage, s.resolution) } catch { /* отдаём как есть */ }
    const a = document.createElement('a'); a.href = url; a.download = `airoom-card-${s.resolution}.png`; a.click()
  }

  const step1Ready = !!s.productImage
  const aspectCss = s.format.replace(':', '/')

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 left-[18%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.07), transparent 70%)' }} />
      <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.4, 0.7, 0.4] }} transition={{ duration: 11, repeat: Infinity, delay: 1 }} className="pointer-events-none absolute bottom-0 right-[5%] w-[480px] h-[480px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.05), transparent 70%)' }} />

      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-16">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId={s.tool} toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/[0.06] px-3.5 py-1.5 text-[11px] tracking-wider text-[#F5C800]">
            <tool.icon size={13} /> {tool.name}
          </span>
        </div>
        <Steps step={step} />

        <div className="mt-10">
          {/* STEP 1 */}
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}>
              {!s.productImage ? (
                <div data-guide="main" {...productDrop.dropProps} onClick={() => productInput.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-16 flex flex-col items-center text-center cursor-pointer ${productDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/12 hover:border-[#F5C800]/50'}`}>
                  <UploadCloud size={56} className="text-[#F5C800] mb-4" />
                  <p className="font-['Unbounded'] font-bold text-xl sm:text-2xl">Загрузите фото товара</p>
                  <p className="text-white/55 text-[15px] mt-2">Перетащите, вставьте (Ctrl+V) или выберите</p>
                  <p className="text-white/40 text-[13px] mt-1">JPG, PNG, WEBP · до 20 МБ</p>
                  <span className="mt-6 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-7 py-3 rounded-xl">Выбрать файл</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div className="relative rounded-2xl border border-white/[0.08] bg-[#242424] p-3">
                    <div className="text-[11px] text-white/45 mb-2">Фото товара</div>
                    <div className="relative aspect-square rounded-xl overflow-hidden bg-[#1c1c1c]">
                      <img src={s.productImage} alt="товар" className="w-full h-full object-cover" />
                      <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={13} className="text-white" strokeWidth={3} /></div>
                    </div>
                    <button onClick={() => { s.setProductImage(null); s.setRefImage(null); setAnalyzedKey(''); setAnalyzed(false) }} className="mt-2 w-full text-xs text-white/45 hover:text-white py-1.5 rounded-lg border border-white/10">Сбросить</button>
                  </div>
                  {!s.refImage ? (
                    <div {...refDrop.dropProps} onClick={() => refInput.current?.click()} className={`relative rounded-2xl border-2 border-dashed transition-colors p-3 flex flex-col items-center justify-center cursor-pointer ${refDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/12 hover:border-[#F5C800]/50'}`}>
                      <ImagePlus size={48} className="text-[#F5C800] mt-2" />
                      <span className="font-['Unbounded'] font-bold text-lg mt-2">Добавить референс</span>
                      <span className="text-[11px] text-white/40 mt-1">перетащите или Ctrl+V</span>
                      <span className="mt-2 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/[0.06] text-white/50">{tool.needsRef ? 'Рекомендуется' : 'По желанию'}</span>
                    </div>
                  ) : (
                    <div className="relative rounded-2xl border border-white/[0.08] bg-[#242424] p-3">
                      <div className="text-[11px] text-white/45 mb-2">Дизайн-референс</div>
                      <div className="relative aspect-square rounded-xl overflow-hidden bg-[#1c1c1c]">
                        <img src={s.refImage} alt="референс" className="w-full h-full object-cover" />
                        <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={13} className="text-white" strokeWidth={3} /></div>
                      </div>
                      <button onClick={() => s.setRefImage(null)} className="mt-2 w-full text-xs text-white/45 hover:text-white py-1.5 rounded-lg border border-white/10">Сбросить</button>
                    </div>
                  )}
                </div>
              )}
              <input ref={productInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onProduct(e.target.files?.[0]); e.target.value = '' }} />
              <input ref={refInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onRef(e.target.files?.[0]); e.target.value = '' }} />

              {/* референс работает через «Анализ»: стиль будет описан нейросетью и применён к вашему товару */}
              {step1Ready && s.refImage && (
                <p className="text-[11.5px] text-white/40 mt-3 leading-relaxed flex items-start gap-1.5"><Sparkles size={13} className="text-[#F5C800] shrink-0 mt-0.5" /> Нейросеть проанализирует стиль референса (цвета, композицию, шрифты) и оформит карточку вашего товара в этом стиле.</p>
              )}

              {s.productImage && (
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {detecting
                        ? <Loader2 size={15} className="text-[#F5C800] animate-spin" />
                        : !analyzed
                          ? <span className="w-5 h-5 rounded-full bg-white/[0.06] border border-white/15 flex items-center justify-center"><Sparkles size={11} className="text-white/45" /></span>
                          : (s.category || s.type)
                            ? <span className="w-5 h-5 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={12} className="text-white" strokeWidth={3} /></span>
                            : <span className="w-5 h-5 rounded-full bg-[#F5C800]/15 border border-[#F5C800]/40 flex items-center justify-center"><AlertTriangle size={11} className="text-[#F5C800]" /></span>}
                      {detecting ? 'ИИ анализирует фото…' : !analyzed ? 'Запустите анализ кнопкой ниже' : (s.category || s.type) ? 'AI определил товар' : 'Не удалось определить — заполните вручную'}
                    </div>
                    {analyzed && !detecting && <button onClick={() => s.productImage && detect(s.productImage)} className="flex items-center gap-1 text-[12px] text-[#F5C800] hover:underline shrink-0"><RotateCw size={12} /> Определить заново</button>}
                  </div>
                  <p className="text-[12px] text-white/40 mb-4">{!analyzed ? 'Анализ определит тип и категорию. Можно также заполнить поля вручную.' : (s.category || s.type) ? 'Проверьте и при необходимости поправьте — на следующем шаге нейросеть разберёт товар подробно.' : 'Не удалось определить — заполните поля вручную или нажмите «Определить заново».'}</p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div><label className="block text-[11px] text-white/45 mb-1.5">Категория</label><input value={s.category} onChange={(e) => s.setCategory(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Категория'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                    <div><label className="block text-[11px] text-white/45 mb-1.5">Тип товара</label><input value={s.type} onChange={(e) => s.setType(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Тип'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                  </div>
                </motion.div>
              )}

              {s.productImage && (
                <div className="mt-6">
                  <div className="flex gap-3">
                    <motion.button whileTap={{ scale: 0.97 }} disabled={!step1Ready || detecting} onClick={() => s.productImage && detect(s.productImage)}
                      className="flex-1 flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      style={analyzed ? { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.8)' } : { background: '#F5C800', color: '#111' }}>
                      {detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : analyzed ? <><RotateCw size={16} /> Анализировать заново</> : <><Sparkles size={16} /> Начать анализ</>}
                    </motion.button>
                    <motion.button whileTap={{ scale: 0.97 }} disabled={!analyzed || detecting} onClick={goToParams}
                      className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      style={analyzed && !detecting ? { background: '#F5C800', color: '#111' } : { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.5)' }}>
                      Далее{needsReanalyze && prepareCost > 0 ? ` · ${prepareCost} ★` : ''} <ArrowRight size={16} />
                    </motion.button>
                  </div>
                  <p className="text-[11px] text-white/35 mt-2">{!analyzed ? 'Анализ определит тип и категорию (бесплатно) — после него откроется «Далее».' : needsReanalyze && prepareCost > 0 ? `«Далее» соберёт характеристики · ${prepareCost} ★` : 'Можно переходить «Далее».'}</p>
                </div>
              )}
            </motion.div>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}>
              <div className="text-center mb-6">
                <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Параметры товара</h2>
                <p className="text-white/50 text-sm mt-2">{analyzing ? 'Нейросеть разбирает товар по всем фото…' : 'AI подробно разобрал товар — проверьте, поправьте и дополните'}</p>
              </div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-white/70">
                  {analyzing ? <Loader2 size={15} className="text-[#F5C800] animate-spin" /> : <SlidersHorizontal size={15} className="text-[#F5C800]" />} Характеристики
                </span>
                {!analyzing && s.specs.length > 0 && <button onClick={() => runDetailed()} className="flex items-center gap-1 text-[13px] text-[#F5C800] hover:underline shrink-0"><RotateCw size={13} /> Пересобрать{prepareCost > 0 ? ` · ${prepareCost} ★` : ''}</button>}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {analyzing && Array.from({ length: 6 }).map((_, i) => <div key={i} className="rounded-xl bg-white/[0.04] h-[68px] animate-pulse" />)}
                {!analyzing && s.specs.map((sp, i) => (
                  <div key={i} className="group relative rounded-xl border border-white/[0.08] bg-[#242424] p-3 pr-9">
                    <button onClick={() => s.setSpecs(s.specs.filter((_, idx) => idx !== i))} title="Удалить характеристику"
                      className="absolute top-2.5 right-2.5 w-6 h-6 rounded-md flex items-center justify-center text-white/30 hover:text-[#EF4444] hover:bg-white/[0.06] transition-colors"><X size={14} /></button>
                    <input value={sp.label} onChange={(e) => s.updateSpec(i, { label: e.target.value })} placeholder="Название характеристики"
                      className="w-full bg-transparent text-[13.5px] font-semibold text-white/90 mb-2 outline-none placeholder:text-white/30 focus:text-white" />
                    <input value={sp.value} onChange={(e) => s.updateSpec(i, { value: e.target.value })}
                      onFocus={() => openSuggest(i)} onBlur={() => setTimeout(() => setSuggestIdx((cur) => cur === i ? null : cur), 180)}
                      placeholder="Значение — впишите или выберите вариант AI"
                      className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50 placeholder:text-white/30" />
                    {suggestIdx === i && (
                      <div className="mt-2 min-h-[26px]">
                        {suggestLoading && !suggestCache[sp.label.trim()] ? (
                          <span className="flex items-center gap-1.5 text-[12.5px] text-white/50"><Loader2 size={12} className="animate-spin text-[#F5C800]" /> AI подбирает варианты…</span>
                        ) : (suggestCache[sp.label.trim()] || []).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Sparkles size={11} className="text-[#F5C800] shrink-0" />
                            {(suggestCache[sp.label.trim()] || []).map((v) => (
                              <button key={v} type="button"
                                onMouseDown={(e) => { e.preventDefault(); s.updateSpec(i, { value: v }); setSuggestIdx(null) }}
                                className="px-3 py-1.5 rounded-full border border-[#F5C800]/35 bg-[#F5C800]/[0.08] text-[13px] text-[#F5C800] hover:bg-[#F5C800]/[0.18] transition-colors">
                                {v}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {!analyzing && (
                <button onClick={() => s.setSpecs([...s.specs, { label: '', value: '' }])}
                  className="mt-3 flex items-center gap-1.5 text-[13px] font-semibold text-[#F5C800] hover:underline">
                  <Plus size={15} /> Добавить характеристику
                </button>
              )}
              {!analyzing && s.specs.length === 0 && <p className="mt-2 text-[12px] text-white/35">Характеристик пока нет — добавьте свою или пересоберите анализом.</p>}

              <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-semibold text-sm">О чём рассказать на карточке</span>
                  <button onClick={aiIdea} disabled={ideaLoading} className="flex items-center gap-1 text-[12px] font-semibold text-[#F5C800] hover:underline disabled:opacity-50">{ideaLoading ? <Loader2 size={12} className="animate-spin" /> : <Lightbulb size={12} />} AI идея</button>
                </div>
                <textarea value={s.infographicText} onChange={(e) => s.setInfographicText(e.target.value)} rows={4} placeholder={'Например:\n✦ Водонепроницаемый материал\n✦ Высокая прочность'}
                  className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50 resize-none placeholder:text-white/25" />
              </div>

              <div className="mt-4 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                <label className="block text-sm font-semibold mb-1.5">Дополнить или уточнить <span className="text-white/35 font-normal text-[12px]">(необязательно)</span></label>
                <p className="text-[12px] text-white/40 mb-2.5">Что учесть при генерации: акценты, стиль, ограничения. Передаётся нейросети вместе с параметрами.</p>
                <textarea value={s.wishes} onChange={(e) => s.setWishes(e.target.value.slice(0, 500))} rows={2} maxLength={500} placeholder="Например: тёплая палитра, без людей в кадре, крупный логотип…"
                  className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50 resize-none placeholder:text-white/25" />
                <div className={`mt-1.5 text-right text-[11px] ${s.wishes.length >= 500 ? 'text-[#F5C800]' : 'text-white/35'}`}>{s.wishes.length} / 500</div>
              </div>

              <div className="mt-5">
                <div className="text-[11px] text-white/45 sm:text-[12px] sm:uppercase sm:tracking-wider sm:text-white/55 mb-2.5">Формат кадра</div>
                <FormatPicker value={s.format} onChange={s.setFormat} />
                <div className="text-[11px] text-white/45 sm:text-[12px] sm:uppercase sm:tracking-wider sm:text-white/55 mb-2.5 mt-5">Разрешение</div>
                <QualityPicker value={s.resolution} onChange={s.setResolution} />
                <p className="text-[11px] text-white/35 mt-7 sm:text-center">Максимально качество - генерация займёт чуть больше времени</p>
                <div className="text-[11px] text-white/45 sm:text-[12px] sm:uppercase sm:tracking-wider sm:text-white/55 mb-2.5 mt-5">Язык текста на инфографике</div>
                <LangPicker value={lang} onChange={setLang} />
              </div>

              <div className="flex items-center justify-between mt-6">
                <button onClick={() => setStep(1)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-5 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                <motion.button whileHover={{ scale: analyzing ? 1 : 1.03 }} whileTap={{ scale: 0.97 }} disabled={analyzing} onClick={() => runGeneration()} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed">{analyzing ? <><Loader2 size={16} className="animate-spin" /> Готовим параметры…</> : <>Сгенерировать{generateCost > 0 ? ` · ${generateCost} ★` : ''} <Wand2 size={16} /></>}</motion.button>
              </div>
            </motion.div>
          )}

          {/* LOADING — полноэкранный оверлей (как у остальных инструментов): шапка и степпер скрыты */}
          {loading && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[2000] bg-[#1c1c1c] flex flex-col items-center justify-center text-center px-8" style={GRID_BG}>
              <button onClick={() => navigate('/app')} className="absolute top-5 left-5 flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] text-white/70 hover:text-white hover:border-white/25 px-3.5 py-2 text-[13px] transition-colors"><ArrowLeft size={16} /> Свернуть в фон</button>
              <div className="mb-6"><GenVisual {...visual} /></div>
              <h3 className="font-['Unbounded'] font-bold text-xl mb-5">Генерируем…</h3>
              <div className="w-full max-w-md">
                <div className="flex items-end justify-between mb-2 gap-3">
                  <AnimatePresence mode="wait"><motion.span key={loaderMsg} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="text-white/45 text-[13px]">{loaderMsg}</motion.span></AnimatePresence>
                  <span className="text-[#F5C800] font-['Unbounded'] font-bold text-lg leading-none tabular-nums shrink-0">{Math.round(progress)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><motion.div className="h-full bg-[#F5C800]" animate={{ width: `${progress}%` }} transition={{ ease: 'easeOut' }} /></div>
              </div>
            </motion.div>
          )}

          {/* STEP 3 */}
          {step === 3 && !loading && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
              <div className="text-center mb-6">
                <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Результат готов</h2>
                {spent > 0 && (
                  <p className="text-white/50 text-[13px] mt-2.5 inline-flex items-center justify-center gap-1.5">
                    Списано за все этапы: <span className="text-[#F5C800] font-bold font-['Unbounded']">{spent} ★</span>
                  </p>
                )}
              </div>

              {resultText ? (
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-5 max-w-xl mx-auto">
                  <div className="flex items-center gap-2 text-[#F5C800] text-sm font-semibold mb-3"><FileText size={15} /> Текст</div>
                  <p className="text-white/80 text-sm leading-relaxed whitespace-pre-line">{resultText}</p>
                  <button onClick={() => { navigator.clipboard?.writeText(resultText); s.setToast({ text: 'Текст скопирован', icon: 'copy' }) }} className="mt-4 flex items-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm px-4 py-2.5 rounded-xl"><Copy size={15} /> Скопировать текст</button>
                </div>
              ) : (
                <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="group relative mx-auto rounded-2xl overflow-hidden border border-white/[0.08] bg-[#242424]" style={{ maxWidth: 440, aspectRatio: aspectCss }}>
                  <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-black/45 backdrop-blur-md text-white/70 text-[10px] uppercase tracking-widest font-mono px-2 py-1 rounded"><Sparkles size={10} className="text-[#F5C800]" /> AI STUDIO</div>
                  {s.resultImage ? (
                    <button type="button" onClick={() => setZoom(s.resultImage)} className="block w-full h-full cursor-zoom-in" title="Открыть в полном размере">
                      <img src={s.resultImage} alt="результат" className="w-full h-full object-cover" />
                      <span className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/55 backdrop-blur-md text-white/85 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"><Maximize2 size={13} /> Открыть</span>
                    </button>
                  ) : <div className="w-full h-full flex items-center justify-center text-white/30"><ImageIcon size={28} /></div>}
                </motion.div>
              )}

              <div className="text-center mt-6">
                <div className="text-sm text-white/55 mb-2.5">Как вам результат?</div>
                <div className="flex justify-center gap-3">
                  <button onClick={() => { if (lastGenId) s.toggleLike(lastGenId); const next = feedback === 'like' ? null : 'like'; setFeedback(next); s.setToast({ text: next ? 'Добавлено в понравившееся!' : 'Убрано из понравившихся', icon: 'thumbs-up' }) }} className="flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm transition-colors" style={{ borderColor: feedback === 'like' ? ACCENT : 'rgba(255,255,255,0.1)', color: feedback === 'like' ? ACCENT : 'rgba(255,255,255,0.7)' }}><ThumbsUp size={15} className={feedback === 'like' ? 'fill-[#F5C800]' : ''} /> Нравится</button>
                  <button onClick={() => { setFeedback('dislike'); if (shouldAskFeedback()) setFeedbackOpen(true); else { s.setToast({ text: 'Генерируем новый вариант…', icon: 'refresh-cw' }); setTimeout(() => runGeneration(), 400) } }} className="flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm transition-colors" style={{ borderColor: feedback === 'dislike' ? ACCENT : 'rgba(255,255,255,0.1)', color: feedback === 'dislike' ? ACCENT : 'rgba(255,255,255,0.7)' }}><ThumbsDown size={15} /> Не нравится</button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-8">
                {!resultText && <button onClick={download} className="flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl"><Download size={16} /> Скачать</button>}
                <button onClick={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm py-3.5 rounded-xl hover:border-white/20"><Share2 size={16} /> Поделиться</button>
                <button onClick={startOver} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm py-3.5 rounded-xl hover:border-white/20"><Plus size={16} /> Создать ещё</button>
              </div>
            </motion.div>
          )}
        </div>
      </div>

      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} onSubmit={(fb) => { setFeedbackOpen(false); setFeedback('dislike'); s.setToast({ text: 'Учитываем правки, генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => runGeneration(fb), 400) }} />
      <ImageZoom src={zoom} onClose={() => setZoom(null)} onDownload={download} alt="Сгенерированная карточка" />
      <StudioToast />
    </div>
  )
}
