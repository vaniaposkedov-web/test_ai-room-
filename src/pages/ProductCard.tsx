import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Upload, SlidersHorizontal, FileText, Camera, Layout, LayoutTemplate, CheckCircle2, Check, X, Plus,
  Images, ImagePlus, HelpCircle, Copy, Sparkles, Loader2, RotateCw, AlertTriangle, Trash2,
  ArrowRight, ArrowLeft, Info, ClipboardCopy, Download, Share2, ThumbsUp,
  ThumbsDown, Expand, Home, Cpu, Wand2, Lightbulb,
} from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, toolStages, fillGenPrompt, formatPhrase } from '@/workspace/tools'
import { FormatPicker, QualityPicker, CountPicker, LangPicker, ResetButton, etaProgress, downloadImageAtRes, useImageDrop } from '@/workspace/wizardKit'
import {
  analyzeProductCard, analyzeDetailed, generateSeo, regenerateDescription, generateImage, analyzeReference, suggestVariantOptions, hasAIKey,
  maxVariantsForTool, langLabel, type ProductSpec, type SeoText, type CardAngleCheck, type Lang,
} from '@/lib/ai'
import GenLoader from '@/workspace/GenLoader'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import ImageZoom from '@/workspace/ImageZoom'
import FeedbackModal, { type Feedback } from '@/workspace/FeedbackModal'
import { shouldAskFeedback } from '@/workspace/feedbackGate'

/* ───────── константы оформления (в стиле рабочей области) ───────── */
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
const MAX_PHOTOS = 5            // всего фото товара: спереди + сзади + до 3 доп.
const MAX_EXTRAS = MAX_PHOTOS - 2
const AI_IDEA_LIMIT = 5         // лимит прокрутки «AI идея» за сессию
// запасные ракурсы для «придуманных» фото, когда их просят больше, чем загружено
const ANGLE_FALLBACK = ['спереди', 'сзади', 'сбоку слева', 'сбоку справа', 'деталь крупным планом', 'три четверти', 'сверху', 'в интерьере', 'в руках', 'этикетка / состав']
const LOADER_MSGS = [
  'Анализируем параметры товара…',
  'Изучаем конкурентов на Wildberries и Ozon…',
  'Подбираем стиль студийной съёмки…',
  'Нейросеть генерирует фотографии…',
  'Создаём продающие обложки…',
  'Формируем SEO-описание…',
  'Финальная обработка детализации…',
]
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const readFile = (file: File, cb: (url: string) => void) => { const r = new FileReader(); r.onload = () => cb(r.result as string); r.readAsDataURL(file) }

/* Ужать большое фото перед отправкой в ИИ — много исходных фото раздувают запрос,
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
const fileSlug = (s: string) => (s || 'photo').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'photo'

const STEP_DEF = [
  { n: 1, label: 'Фото', icon: Images },
  { n: 2, label: 'Параметры', icon: SlidersHorizontal },
  { n: 3, label: 'SEO-текст', icon: FileText },
  { n: 4, label: 'Фото-сетап', icon: Camera },
  { n: 5, label: 'Обложки', icon: LayoutTemplate },
  { n: 6, label: 'Результат', icon: CheckCircle2 },
]

/* ───────── индикатор из 6 шагов (адаптивный) ───────── */
function Steps({ step }: { step: number }) {
  const cur = Math.floor(step)
  return (
    <div className="relative mx-auto max-w-2xl px-2">
      <div className="absolute left-[8.3%] right-[8.3%] top-5 sm:top-6 h-[3px] rounded bg-white/[0.08]" />
      <motion.div
        className="absolute left-[8.3%] top-5 sm:top-6 h-[3px] rounded" style={{ background: ACCENT }}
        initial={false} animate={{ width: `calc((100% - 16.6%) * ${(cur - 1) / (STEP_DEF.length - 1)})` }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      />
      <div className="relative flex items-start">
        {STEP_DEF.map((s) => {
          const done = s.n < cur
          const active = s.n === cur
          const Icon = s.icon
          return (
            <div key={s.n} className="flex-1 flex flex-col items-center gap-2">
              <motion.div
                animate={{
                  background: active || done ? ACCENT : '#242424',
                  scale: active ? 1.1 : 1,
                  boxShadow: active ? '0 0 0 5px rgba(245,200,0,0.12), 0 8px 22px rgba(245,200,0,0.22)' : '0 0 0 0 transparent',
                }}
                transition={{ duration: 0.35 }}
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center border"
                style={{ borderColor: active || done ? ACCENT : 'rgba(255,255,255,0.08)', color: active || done ? '#111' : 'rgba(255,255,255,0.5)' }}
              >
                <AnimatePresence mode="wait">
                  <motion.span key={done ? 'c' : 'i'} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
                    {done ? <Check size={16} strokeWidth={3} /> : <Icon size={16} />}
                  </motion.span>
                </AnimatePresence>
              </motion.div>
              <span className={`hidden sm:block text-[11px] font-semibold text-center leading-tight ${active ? 'text-white' : 'text-white/40'}`}>{s.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ───────── вспомогательные элементы ───────── */
function Badge({ icon: Icon, children }: { icon: typeof Upload; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/[0.06] px-3.5 py-1.5 text-[11px] tracking-wider text-[#F5C800]">
      <Icon size={13} /> {children}
    </span>
  )
}

type Extra = { id: string; url: string; angle: string }

export default function ProductCard() {
  const navigate = useNavigate()
  const s = useStudio()
  const tool = getTool('tool-2')
  const cardStages = toolStages('tool-2')
  const prepareCost = cardStages.find((x) => x.id === 'prepare')?.cost ?? 0
  const generateUnit = cardStages.find((x) => x.id === 'generate')?.cost ?? 0

  const [step, setStep] = useState(1)
  const [spent, setSpent] = useState(0)        // суммарно списано звёзд за сессию
  const [prepaid, setPrepaid] = useState(false)  // этап «подготовка» (SEO) уже оплачен
  const [wishes, setWishes] = useState('')       // пожелания пользователя к товару
  // фото товара: спереди + сзади — обязательные; доп. фото — с указанием ракурса
  const [front, setFront] = useState<string | null>(null)
  const [back, setBack] = useState<string | null>(null)
  const [extras, setExtras] = useState<Extra[]>([])
  // референс
  const [refImage, setRefImage] = useState<string | null>(null)
  const [refName, setRefName] = useState('')
  // анализ (этап 1) — запускается кнопкой, не авто
  const [detecting, setDetecting] = useState(false)
  const [analyzed, setAnalyzed] = useState(false)
  const [category, setCategory] = useState('')
  const [type, setType] = useState('')
  const [advantages, setAdvantages] = useState<string[]>([])
  const [sameProduct, setSameProduct] = useState(true)
  const [sameNote, setSameNote] = useState('')
  const [checks, setChecks] = useState<CardAngleCheck[]>([])
  // параметры и SEO
  const [params, setParams] = useState<ProductSpec[]>([])
  const [paramsLoading, setParamsLoading] = useState(false)
  /* AI-варианты значения характеристики: клик по полю «Значение» → 3 предложения от нейросети
     (можно и вписать своё). Кэш по названию характеристики — повторный клик не дёргает AI.
     Антифрод: клиентский лимит 15 бесплатных подсказок за сессию (guardFree в ai.ts)
     + серверные лимиты cost-0 вызовов (burst/окна/дневные). */
  const [suggestIdx, setSuggestIdx] = useState<number | null>(null)
  const [suggestCache, setSuggestCache] = useState<Record<string, string[]>>({})
  const [suggestLoading, setSuggestLoading] = useState(false)
  const openSuggest = async (i: number) => {
    setSuggestIdx(i)
    const label = params[i]?.label.trim()
    if (!label || suggestCache[label] || !hasAIKey()) return
    setSuggestLoading(true)
    try {
      const opts = await suggestVariantOptions(label, { type: type || category }, { toolId: 'tool-2', stageId: 'options', cost: 0, toolName: tool.name, kind: 'text' })
      setSuggestCache((p) => ({ ...p, [label]: opts.slice(0, 3) }))
    } catch { /* сбой/лимит — кэш не пишем, следующий клик попробует снова */ }
    finally { setSuggestLoading(false) }
  }
  const [seo, setSeo] = useState<SeoText>({ title: '', short: '', full: '' })
  const [seoLoading, setSeoLoading] = useState(false)
  const [ideaLoading, setIdeaLoading] = useState(false)
  const [ideaUses, setIdeaUses] = useState(0)   // лимит прокрутки «AI идея»
  const [lang, setLang] = useState<Lang>('ru')   // язык контента карточки
  // настройки вывода
  const [photoCount, setPhotoCount] = useState(2)
  const [photoFormat, setPhotoFormat] = useState<Format>('3:4')
  const [photoQuality, setPhotoQuality] = useState<Res>('2k')
  const [coverCount, setCoverCount] = useState(2)
  const [coverFormat, setCoverFormat] = useState<Format>('9:16')
  const [coverQuality, setCoverQuality] = useState<Res>('2k')
  // потолок числа изображений зависит от модели генерации, выбранной в админке
  const maxV = maxVariantsForTool('tool-2')
  const PHOTO_COUNTS = [1, 2, 3, 4, 5, 6, 8, 10, 12].filter((n) => n <= maxV)
  const COVER_COUNTS = [1, 2, 3, 4, 6, 8].filter((n) => n <= maxV)
  useEffect(() => { setPhotoCount((c) => Math.min(c, maxV)); setCoverCount((c) => Math.min(c, maxV)) }, [maxV])
  // генерация / результат
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [loaderMsg, setLoaderMsg] = useState(LOADER_MSGS[0])
  const [loaderTitle, setLoaderTitle] = useState('Создаём вашу карточку…')
  const [resultPhotos, setResultPhotos] = useState<{ url: string; angle: string }[]>([])
  const [resultCovers, setResultCovers] = useState<string[]>([])
  const [photoRate, setPhotoRate] = useState<'up' | 'down' | null>(null)
  const [coverRate, setCoverRate] = useState<'up' | 'down' | null>(null)
  const [modalImg, setModalImg] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackTarget, setFeedbackTarget] = useState<'photo' | 'cover'>('photo')

  const frontInput = useRef<HTMLInputElement>(null)
  const backInput = useRef<HTMLInputElement>(null)
  const extraInput = useRef<HTMLInputElement>(null)
  const refInput = useRef<HTMLInputElement>(null)

  useEffect(() => { s.setTool('tool-2') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])

  /* итоговый список фото товара с ракурсами (порядок = порядок кадров) */
  const photoList = (): { url: string; angle: string }[] => [
    ...(front ? [{ url: front, angle: 'спереди' }] : []),
    ...(back ? [{ url: back, angle: 'сзади' }] : []),
    ...extras.filter((e) => e.url).map((e) => ({ url: e.url, angle: e.angle.trim() || 'доп. ракурс' })),
  ]
  const uploadedCount = photoList().length
  const extrasAnglesFilled = extras.every((e) => e.angle.trim().length > 0)
  const step1Ready = !!front && !!back && extrasAnglesFilled
  // любое изменение набора фото сбрасывает анализ — его надо запустить заново
  const resetAnalysis = () => { setAnalyzed(false); setChecks([]); setSameProduct(true); setSameNote('') }

  /* ── загрузка фото (с ужатием), каждое поле — свой обработчик ── */
  const onFront = (f?: File | null) => { if (!f) return; readFile(f, async (url) => { setFront(await downscaleImage(url)); resetAnalysis() }) }
  const onBack = (f?: File | null) => { if (!f) return; readFile(f, async (url) => { setBack(await downscaleImage(url)); resetAnalysis() }) }
  const onExtras = (files: FileList | null) => {
    if (!files || !files.length) return
    const room = MAX_EXTRAS - extras.length
    Array.from(files).slice(0, Math.max(0, room)).forEach((f) => readFile(f, async (url) => {
      const ds = await downscaleImage(url)
      setExtras((prev) => prev.length >= MAX_EXTRAS ? prev : [...prev, { id: uid(), url: ds, angle: '' }])
      resetAnalysis()
    }))
  }
  const removeExtra = (id: string) => { setExtras((prev) => prev.filter((e) => e.id !== id)); resetAnalysis() }
  const setExtraAngle = (id: string, angle: string) => { setExtras((prev) => prev.map((e) => e.id === id ? { ...e, angle } : e)); setAnalyzed(false) }

  const onRefFile = (f?: File | null) => { if (!f) return; setRefName(f.name); readFile(f, async (url) => setRefImage(await downscaleImage(url))) }
  const resetRef = () => { setRefImage(null); setRefName('') }
  // drag&drop + Ctrl+V для доп. ракурсов и референса
  const extraDrop = useImageDrop((f) => { const dt = new DataTransfer(); dt.items.add(f); onExtras(dt.files) }, extras.length >= MAX_EXTRAS)
  const refDrop = useImageDrop((f) => onRefFile(f), !!refImage)

  /* ── этап 1: анализ набора фото (категория/тип + единство товара + сверка ракурсов) ── */
  const detect = async () => {
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан — заполните вручную', icon: 'cpu' }); setAnalyzed(true); return }
    const list = photoList()
    if (!list.length) return
    setDetecting(true)
    try {
      const r = await analyzeProductCard(list, { toolId: 'tool-2', stageId: 'card', cost: 0, toolName: tool.name, kind: 'text' })
      if (r.category) setCategory(r.category)
      if (r.type) setType(r.type)
      setSameProduct(r.sameProduct); setSameNote(r.sameProductNote); setChecks(r.checks)
      setPhotoCount(Math.min(Math.max(list.length, 1), maxV)) // по умолчанию — число загруженных ракурсов
      const issues = (!r.sameProduct ? 1 : 0) + r.checks.filter((c) => !c.ok).length
      s.setToast(issues ? { text: 'AI нашёл, что можно поправить', icon: 'cpu' } : { text: 'AI определил товар!', icon: 'sparkles' })
    } catch { s.setToast({ text: 'Не удалось проанализировать — заполните вручную', icon: 'cpu' }) }
    finally { setDetecting(false); setAnalyzed(true) }
  }

  /* ── 2-й проход: подробный разбор по ВСЕМ фото + правкам пользователя ── */
  const ensureParams = async (force = false) => {
    if ((params.length && !force) || detecting) return
    setParamsLoading(true)
    try {
      const list = photoList()
      if (hasAIKey() && list.length) {
        // референс — только про стиль оформления, в разбор характеристик товара его не даём
        const imgs = list.map((p) => p.url)
        const d = await analyzeDetailed(imgs, { category, type, wishes }, undefined, lang)
        if (d.specs.length) setParams(d.specs)
        if (d.advantages.length) setAdvantages(d.advantages)
      }
    } catch { /* ignore */ }
    finally {
      setParams((prev) => prev.length ? prev : [
        { label: 'Материал', value: '' }, { label: 'Цвет', value: '' },
        { label: 'Размер', value: '' }, { label: 'Особенности', value: '' },
      ])
      setParamsLoading(false)
    }
  }

  const ensureSeo = async () => {
    if (seo.title || seoLoading) return
    setSeoLoading(true)
    try {
      if (hasAIKey()) {
        const r = await generateSeo(category, type, params, advantages, prepaid ? undefined : { toolId: 'tool-2', stageId: 'seo', cost: prepareCost, toolName: tool.name, kind: 'text' }, lang)
        if (!prepaid) { setPrepaid(true); if (prepareCost > 0) setSpent((v) => v + prepareCost) }
        setSeo(r)
      } else throw new Error('NO_KEY')
    } catch {
      setSeo({
        title: [type, category].filter(Boolean).join(' ') || 'Название товара',
        short: advantages.slice(0, 2).join('. ') || 'Краткое продающее описание товара.',
        full: advantages.length ? advantages.map((a) => `✦ ${a}`).join('\n') : '✦ Опишите ключевые преимущества товара',
      })
    } finally { setSeoLoading(false) }
  }

  const aiIdea = async () => {
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан', icon: 'cpu' }); return }
    if (ideaUses >= AI_IDEA_LIMIT) { s.setToast({ text: `Лимит AI-идей исчерпан (${AI_IDEA_LIMIT} на сессию)`, icon: 'cpu' }); return }
    setIdeaLoading(true)
    try { const t = await regenerateDescription(category, type, params, undefined, lang); if (t) { setSeo((p) => ({ ...p, full: t })); setIdeaUses((n) => n + 1); s.setToast({ text: 'AI предложил новый вариант описания', icon: 'sparkles' }) } }
    catch { s.setToast({ text: 'Не удалось сгенерировать', icon: 'cpu' }) }
    finally { setIdeaLoading(false) }
  }

  /* ── навигация мастера ── */
  const goStep = (n: number) => { setStep(n); if (n === 2) ensureParams(); if (n === 3) ensureSeo() }

  /* ── этап «Подготовка» (SEO и характеристики) — списываем при первом переходе к SEO ── */
  const goToSeo = async () => {
    if (!prepaid && prepareCost > 0 && s.balance + s.subLeft < prepareCost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    goStep(3)   // SEO сгенерится в ensureSeo; списание этапа «подготовка» — на сервере при успехе
  }

  /* ── генерация карточки ── */
  const runGeneration = async (rebuild = false, fb?: Feedback) => {
    const units = photoCount + coverCount
    if (generateUnit > 0 && s.balance + s.subLeft < generateUnit * units) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    const list = photoList()
    if (!list.length) { s.setToast({ text: 'Сначала загрузите фото товара', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-2', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    const balBefore = useStudio.getState().balance
    setLoaderTitle(rebuild ? 'Переделываем элементы карточки…' : 'Создаём вашу карточку…')
    setLoading(true); setProgress(0); setLoaderMsg(LOADER_MSGS[0]); setPhotoRate(null); setCoverRate(null)

    const t0 = performance.now(); const pi = window.setInterval(() => setProgress(etaProgress((performance.now() - t0) / 1000, 36)), 150)
    let mi2 = 0; const mi = window.setInterval(() => { mi2 = Math.min(mi2 + 1, LOADER_MSGS.length - 1); setLoaderMsg(LOADER_MSGS[mi2]) }, 1100)

    // Обложка — два запроса, как у Инфографики: №1 — промт «Анализ» + Photo 1 (референс,
    // если загружен) → готовый промт генерации; №2 — этот промт (с подставленными данными)
    // + Photo 1 (фото товара). Студийные фото ракурсов идут своим промтом без референса.
    let basePrompt = ''
    if (coverCount > 0) {
      try { basePrompt = await analyzeReference(refImage || null, 'tool-2', undefined, { guard: false }) }
      catch { /* анализ не удался — обложка соберётся по резервному промту */ }
    }
    const fbClause = fb && (fb.aspects.length || fb.comment)
      ? ` ВАЖНО, исправь по замечаниям пользователя: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.`
      : ''
    const wishClause = wishes.trim() ? ` Учитывай пожелания пользователя: ${wishes.trim()}.` : ''
    const subj = type || category || 'товар'

    // ракурс для кадра i: известные ракурсы → первыми, дальше нейросеть «додумывает»
    const angleFor = (i: number): { angle: string; invent: boolean } => {
      if (i < list.length) return { angle: list[i].angle, invent: false }
      const used = new Set(list.map((x) => x.angle.toLowerCase()))
      const next = ANGLE_FALLBACK.find((a) => !used.has(a.toLowerCase())) || ANGLE_FALLBACK[i % ANGLE_FALLBACK.length]
      used.add(next.toLowerCase())
      return { angle: next, invent: true }
    }
    const photoPrompt = (angle: string, invent: boolean) =>
      `Первое изображение — фото товара пользователя (${subj}). Создай профессиональное студийное фото этого товара для маркетплейса. Ракурс кадра: ${angle}.${invent ? ' Этого ракурса нет среди исходных фото — достоверно реконструируй внешний вид товара с этого ракурса, сохранив форму, цвет, материал и детали.' : ' Сохрани реальный вид товара с этого ракурса.'} Товар крупным планом по центру, чистый студийный фон, мягкий рассеянный свет, фотореализм, без текста и артефактов. Соотношение сторон ${photoFormat}. Высокое качество.${wishClause}${fbClause}`
    // резервный промт обложки — если анализ не вернул готовый промт
    const coverFallback = `Первое изображение — фото товара (${subj}). Собери продающую обложку карточки Wildberries/Ozon: товар крупно по центру, сверху заголовок на ${langLabel(lang)} языке «${(seo.title || subj).slice(0, 42)}», аккуратно вынеси 3–4 преимущества текстом: ${advantages.slice(0, 4).join('; ') || 'ключевые преимущества'}. ВЕСЬ ТЕКСТ на обложке — строго на ${langLabel(lang)} языке. Премиальный фон, читаемая современная типографика, акцентный жёлтый цвет. Соотношение сторон ${coverFormat}.${wishClause}${fbClause}`
    const LANG_EN: Record<string, string> = { ru: 'Russian (русский)', en: 'English', zh: 'Chinese (中文)', fr: 'French (français)' }
    const colorSpec = params.find((x) => /цвет|color/i.test(x.label) && x.value)
    const coverPrompt = basePrompt
      ? fillGenPrompt(basePrompt, {
          type: (seo.title || subj).slice(0, 60),
          category,
          specs: params.filter((x) => x.label && x.value).map((x) => `${x.label}: ${x.value}`).join(', '),
          advantages: advantages.slice(0, 4).join('; '),
          wishes: wishes.trim(),
          format: `${coverFormat} (${formatPhrase(coverFormat)})`,
          resolution: coverQuality.toUpperCase(),
          lang: LANG_EN[lang] || LANG_EN.ru,
          color: colorSpec?.value || '',
        }) + fbClause
      : coverFallback

    const baseFor = (i: number) => list[Math.min(i, list.length - 1)]?.url
    let outPhotos: { url: string; angle: string }[] = []
    let outCovers: string[] = []
    try {
      if (!hasAIKey()) throw new Error('NO_KEY')
      const bill = { toolId: 'tool-2', stageId: 'generate', cost: generateUnit, toolName: tool.name, kind: 'image' as const }
      const meta = Array.from({ length: photoCount }, (_, i) => angleFor(i))
      const photoTasks = meta.map(({ angle, invent }, i) =>
        generateImage(photoPrompt(angle, invent), [baseFor(i)], bill, { quality: photoQuality })
          .then((url) => ({ url, angle })).catch(() => ({ url: baseFor(i), angle })))
      const coverTasks = Array.from({ length: coverCount }, (_, i) =>
        generateImage(coverPrompt, [baseFor(i)], bill, { quality: coverQuality }).catch(() => baseFor(i)))
      const [ph, cv] = await Promise.all([Promise.all(photoTasks), Promise.all(coverTasks)])
      outPhotos = ph.filter((x) => x.url) as { url: string; angle: string }[]
      outCovers = cv.filter(Boolean) as string[]
      const charged = Math.max(0, balBefore - useStudio.getState().balance)
      if (charged > 0) setSpent((v) => v + charged)
    } catch {
      outPhotos = Array.from({ length: photoCount }, (_, i) => ({ url: baseFor(i), angle: angleFor(i).angle })).filter((x) => x.url) as { url: string; angle: string }[]
      outCovers = Array.from({ length: coverCount }, (_, i) => baseFor(i)).filter(Boolean) as string[]
      if (!hasAIKey()) s.setToast({ text: 'AI-ключ не задан — показаны исходные фото', icon: 'cpu' })
    } finally {
      window.clearInterval(pi); window.clearInterval(mi); setProgress(100)
      setResultPhotos(outPhotos); setResultCovers(outCovers)
      // в историю — весь пакет (фото + обложки) одним открываемым блоком
      const pack = [...outPhotos.map((x) => x.url), ...outCovers]
      const id = s.addGeneration({ toolId: 'tool-2', toolName: tool.name, kind: 'image', image: pack[0], images: pack.length > 1 ? pack : undefined, photos: outPhotos.map((x) => x.url), covers: outCovers, seo: (seo.title || seo.short || seo.full) ? seo : undefined, meta: { format: photoFormat, quality: photoQuality, count: photoCount + coverCount, lang } })
      setGenId(id)
      s.endBgGen(outPhotos.length > 0 || outCovers.length > 0)
      setTimeout(() => { setLoading(false); setStep(6); s.setToast({ text: rebuild ? 'Карточка обновлена!' : 'Карточка готова!', icon: 'sparkles' }) }, 350)
    }
  }

  const like = (target: 'photo' | 'cover') => {
    if (target === 'photo') setPhotoRate('up'); else setCoverRate('up')
    if (genId) s.toggleLike(genId)
    s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' })
  }
  const openFeedback = (target: 'photo' | 'cover') => {
    setFeedbackTarget(target)
    if (target === 'photo') setPhotoRate('down'); else setCoverRate('down')
    if (shouldAskFeedback()) setFeedbackOpen(true)
    else { s.setToast({ text: 'Генерируем новый вариант…', icon: 'refresh-cw' }); setTimeout(() => runGeneration(true), 400) }
  }
  const submitFeedback = (fb: Feedback) => {
    setFeedbackOpen(false)
    if (feedbackTarget === 'photo') setPhotoRate('down'); else setCoverRate('down')
    s.setToast({ text: 'Учитываем правки, генерируем заново…', icon: 'refresh-cw' })
    setTimeout(() => runGeneration(true, fb), 400)
  }

  const copy = (text: string, msg = 'Скопировано!') => { navigator.clipboard?.writeText(text); s.setToast({ text: msg, icon: 'copy' }) }
  const copyAll = () => copy(`НАЗВАНИЕ:\n${seo.title}\n\nКОРОТКОЕ ОПИСАНИЕ:\n${seo.short}\n\nПОЛНОЕ ОПИСАНИЕ:\n${seo.full}`, 'Весь SEO-пакет скопирован!')
  /* скачивание с апскейлом под выбранное качество (фото — photoQuality, обложки — coverQuality);
     без кропа, исходник крупнее цели не уменьшается */
  const download = (url: string, name: string, res: Res = photoQuality) => { downloadImageAtRes(url, res, name) }

  const startOver = () => {
    setStep(1); setFront(null); setBack(null); setExtras([]); resetRef(); setDetecting(false); resetAnalysis()
    setSpent(0); setPrepaid(false); setWishes('')
    setCategory(''); setType(''); setAdvantages([]); setParams([]); setSeo({ title: '', short: '', full: '' })
    setResultPhotos([]); setResultCovers([]); setPhotoRate(null); setCoverRate(null); setGenId(null); setIdeaUses(0)
    if (frontInput.current) frontInput.current.value = ''
    if (backInput.current) backInput.current.value = ''
    if (extraInput.current) extraInput.current.value = ''
    if (refInput.current) refInput.current.value = ''
    s.setToast({ text: 'Готово к новой карточке!', icon: 'plus' })
  }

  // адаптивные колонки: на телефоне максимум 2, на десктопе до 3
  const photoGridCls = (n: number) => (n === 1 ? 'grid-cols-1' : n === 2 || n === 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')
  const badChecks = checks.filter((c) => !c.ok)

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 left-[15%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.07), transparent 70%)' }} />
      <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.4, 0.7, 0.4] }} transition={{ duration: 11, repeat: Infinity, delay: 1 }} className="pointer-events-none absolute bottom-0 right-[5%] w-[480px] h-[480px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.05), transparent 70%)' }} />

      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-2" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} />

        <div className="mt-10">
          <AnimatePresence mode="wait">
            {/* ───────── ШАГ 1: Загрузка фото ───────── */}
            {step === 1 && (
              <motion.div key="s1" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-7">
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Загрузите фото товара</h2>
                  <p className="text-white/55 text-[15px] mt-2">Два обязательных кадра — спереди и сзади. Добавьте ракурсы для детальной карточки</p>
                </div>

                {/* обязательные кадры — в жёлтом поле */}
                <div data-guide="main" className="rounded-2xl border border-[#F5C800]/30 bg-[#F5C800]/[0.05] p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-[#F5C800] font-medium mb-3.5">
                    <AlertTriangle size={13} /> Обязательные кадры
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <MainSlot label="Спереди" img={front} onPick={() => frontInput.current?.click()} onClear={() => { setFront(null); resetAnalysis() }} onFile={(f) => onFront(f)} />
                    <MainSlot label="Сзади" img={back} onPick={() => backInput.current?.click()} onClear={() => { setBack(null); resetAnalysis() }} onFile={(f) => onBack(f)} />
                  </div>
                </div>

                {/* дополнительные ракурсы — появляются после первого фото */}
                {(front || back) && (
                <div className="mt-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[12px] uppercase tracking-wider text-white/55 font-medium">Дополнительные ракурсы <span className="text-white/30 normal-case tracking-normal">(необязательно)</span></span>
                    <span className="text-[11px] text-white/35">{uploadedCount} / {MAX_PHOTOS}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {extras.map((e) => (
                      <motion.div key={e.id} layout initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.85, opacity: 0 }} className="rounded-xl border border-white/[0.08] bg-[#242424] p-2">
                        <div className="relative aspect-square rounded-lg overflow-hidden">
                          <img src={e.url} alt="ракурс" className="w-full h-full object-cover" />
                        </div>
                        <input value={e.angle} onChange={(ev) => setExtraAngle(e.id, ev.target.value)} placeholder="Ракурс: слева, деталь…"
                          className={`mt-2 w-full bg-[#2e2e2e] border rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-[#F5C800]/50 placeholder:text-white/25 ${e.angle.trim() ? 'border-white/10' : 'border-[#F5C800]/40'}`} />
                        <ResetButton onClick={() => removeExtra(e.id)} />
                      </motion.div>
                    ))}
                    {extras.length < MAX_EXTRAS && (
                      <button {...extraDrop.dropProps} onClick={() => extraInput.current?.click()} className={`aspect-square rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 text-white/55 hover:text-white transition-colors min-h-[120px] ${extraDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/12 hover:border-[#F5C800]/40 bg-[#242424]'}`}>
                        <Plus size={32} className="text-[#F5C800]/80" /><span className="font-['Unbounded'] font-semibold text-[13px] text-white/80">Добавить ракурс</span>
                        <span className="text-[10px] text-white/35">перетащите / Ctrl+V</span>
                      </button>
                    )}
                  </div>
                  {extras.length > 0 && !extrasAnglesFilled && <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#F5C800]"><Info size={13} /> Укажите ракурс под каждым доп. фото</p>}
                </div>
                )}

                <input ref={frontInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onFront(e.target.files?.[0]); e.target.value = '' }} />
                <input ref={backInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onBack(e.target.files?.[0]); e.target.value = '' }} />
                <input ref={extraInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { onExtras(e.target.files); e.target.value = '' }} />

                {/* референс — появляется после первого фото */}
                {(front || back) && (
                <div className="mt-7">
                  <div className="group relative inline-flex items-center gap-2 text-sm font-semibold mb-3">
                    Референс <span className="text-white/40 font-normal">(необязательно)</span>
                    <HelpCircle size={14} className="text-white/30" />
                    <div className="pointer-events-none absolute bottom-full left-0 mb-2 w-60 rounded-lg border border-white/10 bg-[#111] px-3 py-2 text-[11px] text-white/60 leading-relaxed opacity-0 group-hover:opacity-100 transition-opacity z-30">Фото карточки, которая вам нравится — стиль съёмки, фон, композиция</div>
                  </div>
                  {!refImage ? (
                    <div {...refDrop.dropProps} onClick={() => refInput.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-8 flex flex-col items-center gap-2.5 cursor-pointer ${refDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/12 hover:border-[#F5C800]/40 bg-[#242424] hover:bg-[#2a2a2a]'}`}>
                      <ImagePlus size={48} className="text-[#F5C800]" />
                      <span className="font-['Unbounded'] font-bold text-lg text-white">Добавить референс</span>
                      <span className="text-[11px] text-white/40">перетащите или вставьте (Ctrl+V)</span>
                      <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/[0.06] text-white/55">По желанию</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-[#242424] p-3.5">
                        <div className="relative w-20 h-20 rounded-lg overflow-hidden border border-white/10 shrink-0">
                          <img src={refImage} alt="референс" className="w-full h-full object-cover" />
                          <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={11} className="text-white" strokeWidth={3} /></div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <h5 className="text-sm font-semibold truncate">{refName || 'reference'}</h5>
                        </div>
                      </div>
                      <ResetButton onClick={resetRef} />
                      <p className="text-[11px] text-white/35 mt-1.5">Нейросеть проанализирует стиль референса (цвета, композицию, шрифты) и оформит карточку вашего товара в этом стиле.</p>
                    </>
                  )}
                  <input ref={refInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onRefFile(e.target.files?.[0]); e.target.value = '' }} />
                </div>
                )}

                {/* AI распознавание + сверка */}
                <AnimatePresence>
                  {(front || back) && (
                    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-7 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 text-sm font-semibold">
                          {detecting
                            ? <Loader2 size={15} className="text-[#F5C800] animate-spin" />
                            : !analyzed
                              ? <span className="w-5 h-5 rounded-full bg-white/[0.06] border border-white/15 flex items-center justify-center"><Sparkles size={11} className="text-white/45" /></span>
                              : (category || type)
                                ? <span className="w-5 h-5 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={12} className="text-white" strokeWidth={3} /></span>
                                : <span className="w-5 h-5 rounded-full bg-[#F5C800]/15 border border-[#F5C800]/40 flex items-center justify-center"><AlertTriangle size={11} className="text-[#F5C800]" /></span>}
                          {detecting ? 'ИИ анализирует фото…' : !analyzed ? 'Запустите анализ кнопкой ниже' : (category || type) ? 'AI определил товар' : 'Не удалось определить — заполните вручную'}
                        </div>
                        {analyzed && !detecting && step1Ready && <button onClick={detect} className="flex items-center gap-1 text-[12px] text-[#F5C800] hover:underline shrink-0"><RotateCw size={12} /> Заново</button>}
                      </div>
                      <p className="text-[12px] text-white/40 mb-4">{!analyzed ? 'Анализ определит товар, проверит единство товара на фото и соответствие ракурсов.' : 'Проверьте поля — на следующем шаге нейросеть разберёт товар подробно.'}</p>

                      {/* предупреждения сверки */}
                      <AnimatePresence>
                        {analyzed && !sameProduct && (
                          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-3 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/[0.07] p-3">
                            <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
                            <p className="text-[12.5px] text-white/75 leading-relaxed">Похоже, на фото <b>разные товары</b>{sameNote ? `: ${sameNote}` : ''}. Замените фото или переснимите один и тот же товар.</p>
                          </motion.div>
                        )}
                        {analyzed && badChecks.map((c) => (
                          <motion.div key={c.index} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-3 flex items-start gap-2.5 rounded-xl border border-[#F5C800]/30 bg-[#F5C800]/[0.07] p-3">
                            <AlertTriangle size={16} className="text-[#F5C800] shrink-0 mt-0.5" />
                            <p className="text-[12.5px] text-white/75 leading-relaxed">Фото {c.index + 1} (ракурс «{c.stated}») {c.note ? `похоже на: ${c.note}` : 'не похоже на заявленный ракурс'}. Поправьте подпись ракурса или замените фото.</p>
                          </motion.div>
                        ))}
                      </AnimatePresence>

                      <div className="grid sm:grid-cols-2 gap-3">
                        <div><label className="block text-[11px] text-white/45 mb-1.5">Категория товара</label><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Категория'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                        <div><label className="block text-[11px] text-white/45 mb-1.5">Тип товара</label><input value={type} onChange={(e) => setType(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Тип'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50" /></div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* кнопки: Начать анализ + Далее (как в Инфографике) */}
                {(front || back) && (
                  <div className="mt-6">
                    <div className="flex gap-3">
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!step1Ready || detecting} onClick={detect}
                        className="flex-1 flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={analyzed ? { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.8)' } : { background: '#F5C800', color: '#111' }}>
                        {detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : analyzed ? <><RotateCw size={16} /> Анализировать заново</> : <><Sparkles size={16} /> Начать анализ</>}
                      </motion.button>
                      <motion.button whileTap={{ scale: 0.97 }} disabled={!analyzed || detecting} onClick={() => goStep(2)}
                        className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        style={analyzed && !detecting ? { background: '#F5C800', color: '#111' } : { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.5)' }}>
                        Далее <ArrowRight size={16} />
                      </motion.button>
                    </div>
                    <p className="text-[11px] text-white/35 mt-2">{!step1Ready ? 'Загрузите фото спереди и сзади и укажите ракурсы доп. фото — после этого откроется анализ.' : !analyzed ? 'Анализ бесплатный — определит товар и проверит фото. После него откроется «Далее».' : 'Можно переходить «Далее».'}</p>
                  </div>
                )}
              </motion.div>
            )}

            {/* ───────── ШАГ 2: Параметры товара ───────── */}
            {step === 2 && (
              <motion.div key="s2" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={Cpu}>AI АНАЛИЗИРУЕТ</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Параметры товара</h2>
                  <p className="text-white/50 text-sm mt-2">{paramsLoading ? 'Нейросеть разбирает товар по всем фото…' : 'AI подробно разобрал товар — проверьте, поправьте и дополните'}</p>
                </div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-white/70">
                    {paramsLoading ? <Loader2 size={15} className="text-[#F5C800] animate-spin" /> : <SlidersHorizontal size={15} className="text-[#F5C800]" />} Характеристики
                  </span>
                  {!paramsLoading && params.length > 0 && <button onClick={() => ensureParams(true)} className="flex items-center gap-1 text-[13px] text-[#F5C800] hover:underline shrink-0"><RotateCw size={13} /> Пересобрать</button>}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  {(paramsLoading || detecting) && params.length === 0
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
                <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                  <label className="block text-sm font-semibold mb-1.5">Дополнить или уточнить <span className="text-white/35 font-normal text-[12px]">(необязательно)</span></label>
                  <p className="text-[12px] text-white/40 mb-2.5">Передаётся нейросети при создании SEO-текста и фотографий товара.</p>
                  <textarea value={wishes} onChange={(e) => setWishes(e.target.value.slice(0, 500))} rows={2} maxLength={500} placeholder="Например: акцент на гипоаллергенность, премиум-сегмент, без людей в кадре…"
                    className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-3 text-sm outline-none focus:border-[#F5C800]/50 resize-none placeholder:text-white/25" />
                </div>
                <div className="flex justify-between mt-8">
                  <button onClick={() => goStep(1)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-5 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <motion.button whileHover={{ scale: paramsLoading || detecting ? 1 : 1.03 }} whileTap={{ scale: 0.97 }} disabled={paramsLoading || detecting} onClick={goToSeo} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl disabled:opacity-30 disabled:cursor-not-allowed">{paramsLoading || detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : <>Далее{prepareCost > 0 && !prepaid ? ` · ${prepareCost} ★` : ''} <ArrowRight size={16} /></>}</motion.button>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 3: SEO-описание ───────── */}
            {step === 3 && (
              <motion.div key="s3" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={FileText}>SEO ОПТИМИЗАЦИЯ</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">SEO-описание товара</h2>
                  <p className="text-white/50 text-sm mt-2">AI проанализировал конкурентов на WB и Ozon и подготовил текст</p>
                </div>
                {seoLoading ? (
                  <div className="space-y-5">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="rounded-2xl bg-white/[0.04] animate-pulse" style={{ height: i === 2 ? 200 : i === 1 ? 120 : 90 }} />)}</div>
                ) : (
                  <div className="space-y-5">
                    <SeoCard label="SEO Название товара" hint="Оптимизировано для поиска на маркетплейсах" counter={`${seo.title.length} / 110`} crit={seo.title.length > 100}>
                      <input value={seo.title} onChange={(e) => setSeo((p) => ({ ...p, title: e.target.value }))} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-3 text-sm outline-none focus:border-[#F5C800]/50" />
                    </SeoCard>
                    <SeoCard label="Короткое описание" hint="Выводится в карточке над характеристиками" counter={`${seo.short.length} / 250`} crit={seo.short.length > 240}>
                      <textarea value={seo.short} onChange={(e) => setSeo((p) => ({ ...p, short: e.target.value }))} rows={3} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-3 text-sm outline-none focus:border-[#F5C800]/50 resize-y" />
                    </SeoCard>
                    <SeoCard label="Полное описание" hint="С преимуществами и ключевыми словами" counter={`${seo.full.length} / 2000`} crit={seo.full.length > 1900}
                      action={<button onClick={aiIdea} disabled={ideaLoading} className="flex items-center gap-1.5 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/10 hover:bg-[#F5C800]/[0.18] px-3 py-1.5 text-[12px] text-[#F5C800] disabled:opacity-50 transition-colors">{ideaLoading ? <Loader2 size={12} className="animate-spin" /> : <Lightbulb size={12} />} AI идея</button>}>
                      <textarea value={seo.full} onChange={(e) => setSeo((p) => ({ ...p, full: e.target.value }))} rows={8} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-[#F5C800]/50 resize-y" />
                    </SeoCard>
                  </div>
                )}
                <div className="flex justify-between mt-8">
                  <button onClick={() => goStep(2)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-5 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <motion.button whileHover={{ scale: seoLoading ? 1 : 1.03 }} whileTap={{ scale: 0.97 }} disabled={seoLoading} onClick={() => goStep(4)} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl disabled:opacity-30 disabled:cursor-not-allowed">{seoLoading ? <><Loader2 size={16} className="animate-spin" /> ИИ пишет текст…</> : <>Далее <ArrowRight size={16} /></>}</motion.button>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 4: Параметры фотографий ───────── */}
            {step === 4 && (
              <motion.div key="s4" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={Camera}>НАСТРОЙКИ ФОТО</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Параметры фотографий</h2>
                  <p className="text-white/50 text-sm mt-2">По умолчанию — по числу загруженных ракурсов ({uploadedCount})</p>
                </div>
                <SettingsGroup label="Количество фотографий"><CountPicker value={photoCount} onChange={setPhotoCount} counts={PHOTO_COUNTS} recommended={uploadedCount} /></SettingsGroup>

                {/* меньше, чем загружено — предлагаем удалить лишние ракурсы (спереди/сзади удалить нельзя) */}
                <AnimatePresence>
                  {photoCount < uploadedCount && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mt-4 rounded-2xl border border-[#F5C800]/20 bg-[#F5C800]/[0.05] p-4">
                      <p className="flex items-center gap-2 text-[13px] text-white/70 mb-3"><Info size={15} className="text-[#F5C800]" /> Фото меньше, чем ракурсов. Удалите лишние доп. ракурсы — кадры «спереди» и «сзади» останутся.</p>
                      <div className="flex flex-wrap gap-2.5">
                        {photoList().map((ph, i) => {
                          const locked = i < 2 // front + back
                          const ex = extras.find((e) => e.url === ph.url)
                          return (
                            <div key={i} className="relative w-20">
                              <div className="aspect-square rounded-lg overflow-hidden border border-white/10"><img src={ph.url} alt={ph.angle} className="w-full h-full object-cover" /></div>
                              <span className="block text-[10px] text-white/45 text-center mt-1 truncate">{ph.angle}</span>
                              {locked
                                ? <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 flex items-center justify-center" title="Нельзя удалить"><Check size={11} className="text-white/60" /></span>
                                : ex && <button onClick={() => removeExtra(ex.id)} className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 hover:bg-red-600 flex items-center justify-center"><Trash2 size={11} /></button>}
                            </div>
                          )
                        })}
                      </div>
                    </motion.div>
                  )}
                  {photoCount > uploadedCount && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#F5C800]/25 bg-[#F5C800]/[0.06] p-4">
                      <AlertTriangle size={17} className="text-[#F5C800] shrink-0 mt-0.5" />
                      <p className="text-[13px] text-white/70 leading-relaxed">Вы запросили больше кадров ({photoCount}), чем загружено ракурсов ({uploadedCount}). Недостающие <b>{photoCount - uploadedCount}</b> нейросеть будет <b>додумывать</b> — она реконструирует товар с новых ракурсов, возможны неточности.</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                <SettingsGroup label="Формат кадра"><FormatPicker value={photoFormat} onChange={setPhotoFormat} formats={FORMATS} /></SettingsGroup>
                <SettingsGroup label="Разрешение"><QualityPicker value={photoQuality} onChange={setPhotoQuality} /></SettingsGroup>
                <SettingsGroup label="Язык карточки"><LangPicker value={lang} onChange={setLang} /></SettingsGroup>
                <div className="flex justify-between mt-8">
                  <button onClick={() => goStep(3)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-5 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} onClick={() => goStep(5)} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl">Далее <ArrowRight size={16} /></motion.button>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 5: Параметры обложек ───────── */}
            {step === 5 && (
              <motion.div key="s5" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.4 }}>
                <div className="text-center mb-6"><Badge icon={Layout}>НАСТРОЙКИ ОБЛОЖЕК</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Параметры обложек</h2>
                  <p className="text-white/50 text-sm mt-2">Обложки создаются на основе данных товара и SEO-описания</p>
                </div>
                <div className="flex items-start gap-3 rounded-2xl border border-[#F5C800]/15 bg-[#F5C800]/[0.05] p-4">
                  <Info size={18} className="text-[#F5C800] shrink-0 mt-0.5" />
                  <p className="text-[13px] text-white/60 leading-relaxed">AI создаст обложки на основе описания товара, SEO-названия и характеристик, которые вы указали ранее</p>
                </div>
                <SettingsGroup label="Количество обложек"><CountPicker value={coverCount} onChange={setCoverCount} counts={COVER_COUNTS} /></SettingsGroup>
                <SettingsGroup label="Формат обложки"><FormatPicker value={coverFormat} onChange={setCoverFormat} formats={FORMATS} /></SettingsGroup>
                <SettingsGroup label="Разрешение"><QualityPicker value={coverQuality} onChange={setCoverQuality} /></SettingsGroup>
                <div className="flex justify-between mt-9">
                  <button onClick={() => goStep(4)} className="flex items-center gap-2 border border-white/10 text-white/70 text-sm px-5 py-3.5 rounded-xl hover:border-white/20"><ArrowLeft size={16} /> Назад</button>
                  <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} onClick={() => runGeneration(false)} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-7 py-3.5 rounded-xl">Сгенерировать карточку{generateUnit > 0 ? ` · ${generateUnit * (photoCount + coverCount)} ★` : ''} <Wand2 size={16} /></motion.button>
                </div>
              </motion.div>
            )}

            {/* ───────── ШАГ 6: Результаты ───────── */}
            {step === 6 && (
              <motion.div key="s6" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                <div className="text-center mb-8"><Badge icon={CheckCircle2}>КАРТОЧКА ГОТОВА</Badge>
                  <h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Ваша карточка готова</h2>
                  {spent > 0 && <p className="text-white/50 text-[13px] mt-2.5 inline-flex items-center justify-center gap-1.5">Списано за все этапы: <span className="text-[#F5C800] font-bold font-['Unbounded']">{spent} ★</span></p>}
                </div>

                {/* Фотографии */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424]/60 p-4 sm:p-5">
                  <ResultHeader title="Фотографии товара" meta={`${resultPhotos.length} фото · ${RES.find((r) => r.id === photoQuality)?.label}`} />
                  <div className={`grid gap-3 ${photoGridCls(resultPhotos.length)}`}>
                    {resultPhotos.map((ph, i) => (
                      <motion.div key={i} initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.06 }} className="group relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#1c1c1c]" style={{ aspectRatio: RATIO_CSS[photoFormat] }}>
                        <img src={ph.url} alt={ph.angle} className="w-full h-full object-cover" />
                        <span className="absolute top-2.5 left-2.5 z-10 rounded bg-black/55 backdrop-blur-md px-2 py-0.5 text-[10px] font-medium text-white/85 capitalize">{ph.angle}</span>
                        <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] flex items-center justify-center gap-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <CircleBtn primary onClick={() => download(ph.url, `airoom-${i + 1}-${fileSlug(ph.angle)}.png`)}><Download size={16} /></CircleBtn>
                          <CircleBtn onClick={() => setModalImg(ph.url)}><Expand size={16} /></CircleBtn>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 mt-4">
                    <button onClick={() => resultPhotos.forEach((ph, i) => download(ph.url, `airoom-${i + 1}-${fileSlug(ph.angle)}.png`))} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm px-5 py-3 rounded-xl hover:bg-[#e0b400] transition-colors"><Download size={16} /> Скачать все фото</button>
                    <RateRow label="Качество фото:" value={photoRate} onUp={() => like('photo')} onDown={() => openFeedback('photo')} />
                  </div>
                </div>

                {/* Обложки */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424]/60 p-4 sm:p-5 mt-5">
                  <ResultHeader title="Обложки карточки" meta={`${resultCovers.length} обложек · ${coverFormat}`} />
                  <div className="flex gap-3.5 overflow-x-auto pb-3 [scrollbar-width:thin]">
                    {resultCovers.map((url, i) => (
                      <motion.div key={i} initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.06 }} onClick={() => setModalImg(url)} className="group relative shrink-0 w-36 rounded-2xl overflow-hidden border border-white/[0.08] cursor-pointer hover:border-[#F5C800]/40 transition-colors" style={{ aspectRatio: RATIO_CSS[coverFormat] }}>
                        <img src={url} alt={`обложка ${i + 1}`} className="w-full h-full object-cover" />
                        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded bg-black/65 px-2 py-0.5 text-[9px] text-white">Обложка {i + 1}</span>
                      </motion.div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 mt-4">
                    <button onClick={() => resultCovers.forEach((u, i) => download(u, `airoom-cover-${i + 1}.png`, coverQuality))} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm px-5 py-3 rounded-xl hover:bg-[#e0b400] transition-colors"><Download size={16} /> Скачать обложки</button>
                    <RateRow label="Дизайн обложек:" value={coverRate} onUp={() => like('cover')} onDown={() => openFeedback('cover')} />
                  </div>
                </div>

                {/* SEO */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424]/60 p-4 sm:p-5 mt-5">
                  <ResultHeader title="SEO-описание" meta="Готово к публикации" />
                  <div className="space-y-3.5">
                    <SeoResult label="SEO НАЗВАНИЕ" text={seo.title} bold onCopy={() => copy(seo.title, 'Название скопировано')} btn="Копировать название" />
                    <SeoResult label="КОРОТКОЕ ОПИСАНИЕ" text={seo.short} onCopy={() => copy(seo.short, 'Скопировано')} btn="Копировать" />
                    <SeoResult label="ПОЛНОЕ SEO ОПИСАНИЕ" text={seo.full} onCopy={() => copy(seo.full, 'Описание скопировано')} btn="Копировать всё описание" />
                  </div>
                  <button onClick={copyAll} className="flex items-center gap-2 mx-auto mt-5 rounded-xl border border-[#F5C800]/30 hover:bg-[#F5C800]/[0.08] px-7 py-3.5 text-sm font-semibold text-[#F5C800] transition-colors"><ClipboardCopy size={16} /> Скопировать весь SEO-пакет</button>
                </div>

                <div className="flex flex-col sm:flex-row justify-center gap-3 mt-10">
                  <button onClick={() => copy(location.href, 'Ссылка скопирована')} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm px-6 py-3.5 rounded-xl hover:border-white/20"><Share2 size={16} /> Поделиться</button>
                  <button onClick={() => navigate('/')} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm px-6 py-3.5 rounded-xl hover:border-white/20"><Home size={16} /> На главную</button>
                  <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} onClick={startOver} className="flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl"><Plus size={16} /> Создать ещё</motion.button>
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
            <h3 className="font-['Unbounded'] font-bold text-xl text-center">{loaderTitle}</h3>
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

      {/* ───────── полноэкранный просмотр с зумом ───────── */}
      <ImageZoom src={modalImg} onClose={() => setModalImg(null)} alt="Карточка товара" />

      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} onSubmit={submitFeedback} />
      <StudioToast />
    </div>
  )
}

/* ───────── мелкие подкомпоненты ───────── */
function MainSlot({ label, img, onPick, onClear, onFile }: { label: string; img: string | null; onPick: () => void; onClear: () => void; onFile?: (f: File) => void }) {
  const { dropProps, isOver } = useImageDrop((f) => onFile?.(f), !!img)
  if (!img) {
    return (
      <button {...dropProps} onClick={onPick} className={`aspect-square rounded-xl border-2 border-dashed transition-colors flex flex-col items-center justify-center gap-3 text-white ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-[#F5C800]/40 hover:border-[#F5C800]/70 bg-[#1c1c1c]/40 hover:bg-[#F5C800]/[0.04]'}`}>
        <ImagePlus size={48} className="text-[#F5C800]" />
        <span className="font-['Unbounded'] font-bold text-lg sm:text-xl">{label}</span>
        <span className="text-[13px] text-white/55">перетащите, Ctrl+V или нажмите</span>
      </button>
    )
  }
  return (
    <div>
      <div className="relative aspect-square rounded-xl overflow-hidden border border-white/[0.08] bg-[#1c1c1c]">
        <img src={img} alt={label} className="w-full h-full object-cover" />
        <span className="absolute top-2 left-2 rounded bg-black/60 backdrop-blur-md px-2 py-0.5 text-[10px] font-medium text-white/85">{label}</span>
        <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={13} className="text-white" strokeWidth={3} /></div>
      </div>
      <ResetButton onClick={onClear} />
    </div>
  )
}
function SettingsGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-7">
      <span className="block text-[12px] uppercase tracking-wider text-white/55 mb-3">{label}</span>
      {children}
    </div>
  )
}
function SeoCard({ label, hint, counter, crit, action, children }: { label: string; hint: string; counter: string; crit?: boolean; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div><h4 className="text-sm font-semibold">{label}</h4><p className="text-[12px] text-white/45 mt-0.5">{hint}</p></div>
        {action}
      </div>
      {children}
      <div className={`text-right text-[11px] mt-1.5 ${crit ? 'text-[#F5C800]' : 'text-white/25'}`}>{counter} символов</div>
    </div>
  )
}
function ResultHeader({ title, meta }: { title: string; meta: string }) {
  return <div className="flex items-center justify-between gap-3 mb-4"><h3 className="text-[17px] font-semibold">{title}</h3><span className="text-[12px] text-white/50">{meta}</span></div>
}
function CircleBtn({ primary, onClick, children }: { primary?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-110 ${primary ? 'bg-[#F5C800] text-[#111]' : 'bg-white/15 text-white hover:bg-white/25'}`}>{children}</button>
}
function RateRow({ label, value, onUp, onDown }: { label: string; value: 'up' | 'down' | null; onUp: () => void; onDown: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[12px] text-white/50">{label}</span>
      <button onClick={onUp} className="flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] transition-colors" style={{ borderColor: value === 'up' ? ACCENT : 'rgba(255,255,255,0.1)', color: value === 'up' ? ACCENT : 'rgba(255,255,255,0.6)', background: value === 'up' ? 'rgba(245,200,0,0.06)' : 'transparent' }}><ThumbsUp size={13} className={value === 'up' ? 'fill-[#F5C800]' : ''} /> Нравится</button>
      <button onClick={onDown} className="flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] transition-colors" style={{ borderColor: value === 'down' ? ACCENT : 'rgba(255,255,255,0.1)', color: value === 'down' ? ACCENT : 'rgba(255,255,255,0.6)' }}><ThumbsDown size={13} /> Не нравится</button>
    </div>
  )
}
function SeoResult({ label, text, bold, onCopy, btn }: { label: string; text: string; bold?: boolean; onCopy: () => void; btn: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#1c1c1c]/60 p-5">
      <span className="text-[9px] font-semibold tracking-[0.1em] text-white/50">{label}</span>
      <p className={`text-white mt-2.5 whitespace-pre-line ${bold ? 'font-semibold text-[15px] leading-snug' : 'text-sm leading-relaxed'}`}>{text || '—'}</p>
      <button onClick={onCopy} className="mt-3.5 flex items-center gap-1.5 rounded-lg border border-white/10 px-4 py-2 text-[12px] text-white/60 hover:border-white/25 hover:text-white transition-colors"><Copy size={13} /> {btn}</button>
    </div>
  )
}
