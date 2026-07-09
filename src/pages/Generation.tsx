import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Sparkles, Image as ImageIcon, Wand2, X, Plus, Camera, Building2, Leaf, Moon, Gift, Maximize2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolTotalCost, fillGenPrompt, formatPhrase } from '@/workspace/tools'
import { generateImage, analyzeReference, hasAIKey, maxVariantsForTool } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import ImageZoom from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl, useImageDrop, downloadImageAtRes,
  RATIO_CSS, FeedbackModal, variantCounts, CountPicker, type Res, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Промт', icon: Wand2 }, { n: 2, label: 'Результат', icon: ImageIcon }]
const MSGS = ['Читаем промт…', 'Строим композицию…', 'Подбираем свет и фон…', 'Рендерим сцену…', 'Финальная детализация…']
const PRESETS: { label: string; icon: LucideIcon; text: string }[] = [
  { label: 'Студия', icon: Camera, text: 'студийная съёмка, чистый градиентный фон, мягкий объёмный свет' },
  { label: 'Город', icon: Building2, text: 'городская lifestyle-сцена, урбанистический фон, естественный свет' },
  { label: 'Природа', icon: Leaf, text: 'природная сцена, зелень и натуральные материалы, дневной свет' },
  { label: 'Ночь / неон', icon: Moon, text: 'ночная сцена с неоновой подсветкой, отражения, атмосферный свет' },
  { label: 'Праздник', icon: Gift, text: 'праздничная сцена, боке-огни, тёплое настроение, декор' },
]

export default function Generation() {
  const s = useStudio()
  const navigate = useNavigate()
  const tool = getTool('tool-7')
  const [step, setStep] = useState(1)
  const [prompt, setPrompt] = useState('')
  const [refs, setRefs] = useState<string[]>([])
  const [format, setFormat] = useState<Format>('1:1')
  const [quality, setQuality] = useState<Res>('2k')
  const [count, setCount] = useState(2)
  const cost = toolTotalCost('tool-7') * count
  const maxV = maxVariantsForTool('tool-7')
  const COUNTS = variantCounts(maxV, 1)
  useEffect(() => { setCount((c) => Math.min(c, maxV)) }, [maxV])
  const [results, setResults] = useState<string[]>([])
  const [zoom, setZoom] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  useEffect(() => { s.setTool('tool-7') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])
  const addRef = (f: File) => fileToDataUrl(f, (u) => setRefs((p) => [...p, u].slice(0, 5)))
  const { dropProps, isOver } = useImageDrop(addRef, refs.length >= 5)

  const togglePreset = (t: string) => setPrompt((p) => (p.includes(t) ? p : (p.trim() ? p.trim() + ', ' : '') + t))

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!refs.length) { s.setToast({ text: 'Добавьте хотя бы один референс', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-7', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start(`Создаём ${count > 1 ? count + ' варианта' : 'изображение'}…`, 14 * count, { phase: 'analyze', image: refs[0], renderImage: refs[0] })
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    // Два запроса, как у Инфографики: №1 — промт «Анализ» + референсы → готовый промт генерации;
    // №2 — этот промт (с подставленными данными) БЕЗ изображений — фото создаётся с нуля.
    let basePrompt = ''
    try { basePrompt = await analyzeReference(refs, 'tool-7', undefined, { guard: false }) }
    catch { /* анализ не удался — резервный шаблон с прямыми референсами */ }
    if (basePrompt) loader.setPrompt(basePrompt) // фаза «промт» покажет реальный текст
    const scene = prompt.trim() || 'красивая премиальная сцена'
    const base = basePrompt
      ? fillGenPrompt(basePrompt, { type: '', category: '', specs: '', advantages: '', wishes: scene, format: `${format} (${formatPhrase(format)})`, resolution: quality.toUpperCase(), lang: 'Russian (русский)', color: '' }) + fbc
      : buildPrompt('tool-7', { type: '', category: '', specs: [], text: scene, format, styleMode: 'inspire', hasRef: refs.length > 0 }) + fbc
    const genImages = basePrompt ? [] : refs // при готовом промте фото не прикладываются
    const out: string[] = []
    for (let i = 0; i < count; i++) {
      try { if (!hasAIKey()) throw new Error('NO'); out.push(await generateImage(base + (count > 1 ? ` Вариант ${i + 1}, отличается ракурсом и деталями.` : ''), genImages, { toolId: 'tool-7', stageId: 'generate', cost: toolTotalCost('tool-7'), toolName: tool.name, kind: 'image' }, { quality })) }
      catch { if (refs[0]) out.push(refs[0]) }
    }
    loader.stop()
    setResults(out)
    if (out.length) setGenId(s.addGeneration({ toolId: 'tool-7', toolName: tool.name, kind: 'image', image: out[0], images: out, meta: { format, quality, count } }))
    s.endBgGen(out.length > 0)
    setStep(2); s.setToast({ text: 'Готово!', icon: 'sparkles' })
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setResults([]) }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-7" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Создайте фото с нуля</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Опишите сцену, добавьте референсы — нейросеть сгенерирует фото товара</p></div>
              <div data-guide="main" className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, 1000))} rows={4} maxLength={1000} placeholder="Например: премиальные часы на мраморной поверхности, мягкий студийный свет, золотые блики…" className="w-full bg-transparent resize-none outline-none text-[15px] placeholder:text-white/30" />
                <div className={`text-right text-[11px] ${prompt.length >= 1000 ? 'text-[#F5C800]' : 'text-white/30'}`}>{prompt.length} / 1000</div>
              </div>
              <SettingsGroup label="Быстрые пресеты сцены">
                <div className="flex flex-wrap gap-2.5">{PRESETS.map((p) => <button key={p.label} onClick={() => togglePreset(p.text)} className="flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#242424] hover:border-[#F5C800]/40 px-4 py-2 text-[13px] text-white/75 transition-colors"><p.icon size={15} className="text-[#F5C800]" /> {p.label}</button>)}</div>
              </SettingsGroup>
              <SettingsGroup label="Референсы — минимум 1, до 5">
                <p className="text-[12px] text-white/40 -mt-1.5 mb-2.5">Фото для стиля, настроения или композиции — нейросеть проанализирует их и соберёт промт генерации</p>
                <div className="flex flex-wrap gap-3 sm:items-start" {...dropProps}>
                  {refs.map((r, i) => (
                    <div key={i} className="w-20 sm:w-32">
                      <div className="relative w-20 h-20 sm:w-full sm:h-32 rounded-xl overflow-hidden border border-white/10 bg-[#1c1c1c]">
                        <img src={r} alt="реф" className="w-full h-full object-cover" />
                        <button onClick={() => setRefs(refs.filter((_, idx) => idx !== i))} className="sm:hidden absolute top-1 right-1 bg-black/60 hover:bg-red-600 rounded-full p-0.5 transition-colors"><X size={12} /></button>
                      </div>
                      <div className="hidden sm:block"><ResetButton onClick={() => setRefs(refs.filter((_, idx) => idx !== i))} /></div>
                    </div>
                  ))}
                  {refs.length < 5 && <button onClick={() => input.current?.click()} className={`w-20 h-20 sm:w-32 sm:h-32 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 text-white/40 transition-colors ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/15 hover:border-[#F5C800]/50'}`}><Plus size={26} className="text-[#F5C800]/80" /><span className="font-['Unbounded'] font-semibold text-[11px] text-white/80">{refs.length}/5</span></button>}
                </div>
                <p className="text-[11px] text-white/30 mt-2">Можно перетащить файлы сюда или вставить из буфера (Ctrl+V)</p>
                <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { Array.from(e.target.files || []).forEach((f) => fileToDataUrl(f, (u) => setRefs((p) => [...p, u].slice(0, 5)))); e.target.value = '' }} />
              </SettingsGroup>
              <SettingsGroup label="Формат"><FormatPicker value={format} onChange={setFormat} /></SettingsGroup>
              <SettingsGroup label="Качество"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>
              <SettingsGroup label="Количество вариантов">
                <CountPicker value={count} onChange={setCount} counts={COUNTS} />
              </SettingsGroup>
              <div className="flex justify-end mt-9"><GenerateButton dataGuide="cta" onClick={() => run()} disabled={refs.length === 0} icon={Sparkles}>Сгенерировать · {cost} ★</GenerateButton></div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">{results.length > 1 ? `${results.length} варианта готовы` : 'Изображение готово'}</h2><p className="text-white/50 text-sm mt-2">Нажмите на изображение, чтобы увеличить</p></div>
              <div className={`grid gap-3 ${results.length > 1 ? 'grid-cols-2' : 'grid-cols-1 max-w-[440px] mx-auto'}`}>
                {results.map((r, i) => (
                  <motion.button key={i} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.08 }} onClick={() => setZoom(r)} className="group relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#242424]" style={{ aspectRatio: RATIO_CSS[format] }}>
                    <img src={r} alt={`вариант ${i + 1}`} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-colors"><Maximize2 size={22} className="opacity-0 group-hover:opacity-100 transition-opacity" /></div>
                  </motion.button>
                ))}
              </div>
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
              <ResultActions onDownload={() => results[0] && downloadImageAtRes(results[0], quality, `airoom-generation-${quality}.png`)} onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} />
            </motion.div>
          )}
        </div>
      </div>

      <ImageZoom src={zoom} onClose={() => setZoom(null)} alt="Сгенерированное изображение" />

      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} visual={loader.visual} onBack={() => navigate('/app')} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
