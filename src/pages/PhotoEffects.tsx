import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Wand2, Image as ImageIcon, ImageUp, ImagePlus, Sun, Zap, Camera, Sunset, Moon, CloudFog, Sparkles } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolTotalCost, fillGenPrompt, formatPhrase } from '@/workspace/tools'
import { generateImage, analyzeReference, hasAIKey } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import { ZoomableImage } from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl, useImageDrop, downloadImageAtRes,
  RATIO_CSS, FeedbackModal, type Res, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Настройка', icon: Wand2 }, { n: 2, label: 'Результат', icon: ImageIcon }]
const MSGS = ['Анализируем кадр…', 'Подбираем световую схему…', 'Накладываем эффект…', 'Тонкая настройка свечения…', 'Финальная обработка…']
const EFFECTS: { id: string; label: string; icon: LucideIcon; prompt: string }[] = [
  { id: 'sun', label: 'Солнечные блики', icon: Sun, prompt: 'тёплые солнечные блики и лучи света, мягкое сияние' },
  { id: 'neon', label: 'Неоновое свечение', icon: Zap, prompt: 'неоновая подсветка, насыщенные цветные блики, тёмный фон' },
  { id: 'studio', label: 'Студийные вспышки', icon: Camera, prompt: 'яркие студийные вспышки, контрастный свет, чистые блики' },
  { id: 'golden', label: 'Золотой час', icon: Sunset, prompt: 'тёплый золотой свет заката, мягкие длинные тени' },
  { id: 'moon', label: 'Лунный свет', icon: Moon, prompt: 'холодный лунный свет, синие тона, атмосферное освещение' },
  { id: 'fog', label: 'Мягкая дымка', icon: CloudFog, prompt: 'лёгкая дымка и туман, рассеянный мягкий свет, глубина' },
]

export default function PhotoEffects() {
  const s = useStudio()
  const navigate = useNavigate()
  const tool = getTool('tool-8')
  const cost = toolTotalCost('tool-8')
  const [step, setStep] = useState(1)
  const [photo, setPhoto] = useState<string | null>(null)
  const [refImage, setRefImage] = useState<string | null>(null)
  const [effect, setEffect] = useState<string | null>(null) // необязательный пресет
  const [custom, setCustom] = useState('')                  // свой промт-эффект
  const [format, setFormat] = useState<Format>('1:1')
  const [quality, setQuality] = useState<Res>('2k')
  const [result, setResult] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const refInput = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  useEffect(() => { s.setTool('tool-8') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])
  const photoDrop = useImageDrop((f) => fileToDataUrl(f, setPhoto), !!photo)
  const refDrop = useImageDrop((f) => fileToDataUrl(f, setRefImage), !!refImage)

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-8', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start('Применяем эффект…', 16, refImage ? { phase: 'analyze', image: refImage, renderImage: photo } : { phase: 'render', image: photo })
    // С референсом — два запроса, как у Инфографики: №1 промт «Анализ» + Photo 1 (референс) →
    // готовый промт обработки; №2 этот промт + Photo 1 (фото товара). Без референса — один
    // запрос по шаблону: выбранный эффект и свои слова подставляются в {text}.
    const effText = [EFFECTS.find((e) => e.id === effect)?.prompt, custom.trim()].filter(Boolean).join('; ')
    let basePrompt = ''
    if (refImage) {
      try { basePrompt = await analyzeReference(refImage, 'tool-8', undefined, { guard: false }) }
      catch { /* анализ не удался — обработаем по шаблону */ }
    }
    if (basePrompt) loader.setPrompt(basePrompt)
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    const prompt = basePrompt
      ? fillGenPrompt(basePrompt, { type: '', category: '', specs: '', advantages: '', wishes: effText, format: `${format} (${formatPhrase(format)})`, resolution: quality.toUpperCase(), lang: 'Russian (русский)', color: '' }) + fbc
      : buildPrompt('tool-8', { type: '', category: '', specs: [], text: effText, format, styleMode: 'inspire', hasRef: false }) + fbc
    let out: string | null = null
    try { if (!hasAIKey() || !photo) throw new Error('NO'); out = await generateImage(prompt, [photo], { toolId: 'tool-8', stageId: 'generate', cost, toolName: tool.name, kind: 'image' }, { quality }) }
    catch { out = photo }
    finally {
      loader.stop(); setResult(out)
      if (out) setGenId(s.addGeneration({ toolId: 'tool-8', toolName: tool.name, kind: 'image', image: out, meta: { format, quality } }))
      s.endBgGen(!!out)
      setStep(2); s.setToast({ text: 'Эффект применён!', icon: 'sparkles' })
    }
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setPhoto(null); setRefImage(null); setEffect(null); setCustom(''); setResult(null); if (input.current) input.current.value = ''; if (refInput.current) refInput.current.value = '' }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-8" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Световые и кинематографические эффекты</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Добавьте свет, блики и атмосферу — товар остаётся в центре</p></div>
              {!photo ? (
                <div data-guide="main" {...photoDrop.dropProps} onClick={() => input.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-14 flex flex-col items-center text-center cursor-pointer ${photoDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.1]' : 'border-[#F5C800]/30 hover:border-[#F5C800]/60 bg-[#F5C800]/[0.03]'}`}>
                  <ImageUp size={56} className="text-[#F5C800]/80 mb-4" /><p className="font-['Unbounded'] font-bold text-xl sm:text-2xl">Загрузите фото</p><p className="text-white/50 text-[15px] mt-2">Перетащите, вставьте (Ctrl+V) или выберите</p><p className="text-white/40 text-[13px] mt-1">JPG, PNG, WEBP · до 20 МБ</p><span className="mt-6 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-7 py-3 rounded-xl">Выбрать фото</span>
                </div>
              ) : (
                <div>
                  <div className="max-w-sm mx-auto rounded-2xl border border-[#F5C800]/40 bg-[#242424] p-2">
                    <img src={photo} alt="фото" className="w-full rounded-xl block" />
                    <ResetButton onClick={() => setPhoto(null)} />
                  </div>
                  <SettingsGroup label="Референс стиля (необязательно)">
                    {!refImage ? (
                      <div {...refDrop.dropProps} onClick={() => refInput.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-6 flex flex-col items-center text-center cursor-pointer ${refDrop.isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/15 hover:border-[#F5C800]/50 bg-white/[0.02]'}`}>
                        <ImagePlus size={40} className="text-[#F5C800] mb-2" />
                        <p className="font-['Unbounded'] font-bold text-base text-white">Загрузить референс</p>
                        <p className="text-white/50 text-[13px] mt-1.5 max-w-xs px-4">Фото с нужным светом и атмосферой — эффект возьмём с него</p>
                      </div>
                    ) : (
                      <div>
                        <div className="max-w-[200px] rounded-2xl border border-white/15 bg-[#242424] p-2">
                          <img src={refImage} alt="референс" className="w-full rounded-xl block" />
                          <ResetButton onClick={() => setRefImage(null)} />
                        </div>
                        <p className="flex items-start gap-2 text-[12.5px] text-white/45 mt-3"><Sparkles size={14} className="text-[#F5C800] shrink-0 mt-0.5" />Нейросеть проанализирует стиль референса (свет, цвет, атмосферу) и применит его к вашему фото — выбирать эффекты не нужно.</p>
                      </div>
                    )}
                  </SettingsGroup>
                  {!refImage && (
                    <>
                      <SettingsGroup label="Эффект (необязательно)">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {EFFECTS.map((e) => { const on = effect === e.id; return (
                            <button key={e.id} onClick={() => setEffect(on ? null : e.id)} className="flex flex-col items-center gap-2 rounded-2xl border py-4 transition-colors" style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#242424' }}>
                              <e.icon size={20} className={on ? 'text-[#F5C800]' : 'text-white/55'} /><span className={`text-[12.5px] ${on ? 'text-white' : 'text-white/65'}`}>{e.label}</span>
                            </button>
                          ) })}
                        </div>
                      </SettingsGroup>
                      <SettingsGroup label="Свои эффекты (необязательно)">
                        <textarea value={custom} onChange={(e) => setCustom(e.target.value.slice(0, 500))} rows={3} placeholder="Опишите нужный эффект своими словами: например, капли дождя на стекле, боке-огни на фоне, лёгкий снег…" className="w-full rounded-2xl border border-white/10 bg-[#242424] px-4 py-3 text-sm text-white placeholder:text-white/25 outline-none focus:border-[#F5C800]/60 resize-none" />
                        <div className="text-right text-[11px] text-white/25 mt-1">{custom.length}/500</div>
                      </SettingsGroup>
                    </>
                  )}
                  <SettingsGroup label="Формат кадра"><FormatPicker value={format} onChange={setFormat} /></SettingsGroup>
                  <SettingsGroup label="Качество"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>
                </div>
              )}
              <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fileToDataUrl(f, setPhoto); e.target.value = '' }} />
              <input ref={refInput} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fileToDataUrl(f, setRefImage); e.target.value = '' }} />
              <div className="flex justify-end mt-9"><GenerateButton dataGuide="cta" onClick={() => run()} disabled={!photo} icon={Sparkles}>Применить эффект · {cost} ★</GenerateButton></div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Эффект применён</h2></div>
              <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="relative mx-auto max-w-[440px] rounded-2xl overflow-hidden border border-white/[0.08] bg-[#242424]" style={{ aspectRatio: RATIO_CSS[format] }}>
                <span className="absolute top-3 left-3 z-10 flex items-center gap-1.5 rounded-lg bg-[#F5C800]/15 border border-[#F5C800]/25 px-2.5 py-1 text-[10px] tracking-wider text-[#F5C800]"><Sparkles size={11} /> AI STUDIO</span>
                {result ? <ZoomableImage src={result} alt="Фото с эффектом" /> : <div className="w-full h-full flex items-center justify-center text-white/30"><ImageIcon size={28} /></div>}
              </motion.div>
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
              <ResultActions onDownload={() => result && downloadImageAtRes(result, quality, `airoom-effect-${quality}.png`)} onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} />
            </motion.div>
          )}
        </div>
      </div>
      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} visual={loader.visual} onBack={() => navigate('/app')} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
