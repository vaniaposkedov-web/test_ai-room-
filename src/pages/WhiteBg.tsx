import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Scan, ImageUp, Image as ImageIcon, Eraser, Sun, Wand2, Layers, Sparkles, Maximize2 } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolTotalCost } from '@/workspace/tools'
import { generateImage, hasAIKey } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import ImageZoom from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl, useImageDrop, downloadImageAtRes,
  RATIO_CSS, FeedbackModal, type Res, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Фото', icon: Scan }, { n: 2, label: 'Результат', icon: ImageIcon }]
const MSGS = ['Анализируем снимок…', 'Удаляем фон…', 'Выравниваем свет…', 'Ретушируем дефекты…', 'Готовим под маркетплейс…']
const CHIPS = [['Удаление фона', Eraser], ['Выравнивание света', Sun], ['Ретушь дефектов', Wand2], ['Формат маркетплейса', Layers]] as const

export default function WhiteBg() {
  const s = useStudio()
  const navigate = useNavigate()
  const tool = getTool('tool-6')
  const cost = toolTotalCost('tool-6')
  const [step, setStep] = useState(1)
  const [photo, setPhoto] = useState<string | null>(null)
  const [format, setFormat] = useState<Format>('1:1')
  const [quality, setQuality] = useState<Res>('2k')
  const [result, setResult] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const [zoom, setZoom] = useState<string | null>(null) // результат на полном экране с зумом
  const input = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  useEffect(() => { s.setTool('tool-6') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])
  const { dropProps, isOver } = useImageDrop((f) => fileToDataUrl(f, setPhoto), !!photo)

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-6', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start('Убираем фон…', 14, { phase: 'render', image: photo })
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    const prompt = buildPrompt('tool-6', { type: '', category: '', specs: [], text: '', format, styleMode: 'inspire', hasRef: false }) + fbc
    let out: string | null = null
    try { if (!hasAIKey() || !photo) throw new Error('NO'); out = await generateImage(prompt, [photo], { toolId: 'tool-6', stageId: 'generate', cost, toolName: tool.name, kind: 'image' }, { quality }) }
    catch { out = photo }
    finally {
      loader.stop(); setResult(out)
      if (out) setGenId(s.addGeneration({ toolId: 'tool-6', toolName: tool.name, kind: 'image', image: out, meta: { format, quality } }))
      s.endBgGen(!!out)
      setStep(2); s.setToast({ text: 'Фон удалён!', icon: 'sparkles' })
    }
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })

  const startOver = () => { setStep(1); setPhoto(null); setResult(null); if (input.current) input.current.value = '' }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-6" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Чистый белый фон за секунды</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Загрузите фото — нейросеть удалит фон, выровняет свет и подготовит под стандарты маркетплейсов</p></div>
              {!photo ? (
                <div data-guide="main" {...dropProps} onClick={() => input.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-14 flex flex-col items-center text-center cursor-pointer ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.1]' : 'border-[#F5C800]/30 hover:border-[#F5C800]/60 bg-[#F5C800]/[0.03] hover:bg-[#F5C800]/[0.06]'}`}>
                  <ImageUp size={56} className="text-[#F5C800]/80 mb-4" /><p className="font-['Unbounded'] font-bold text-xl sm:text-2xl">Загрузите фото товара</p><p className="text-white/55 text-[15px] mt-2">Перетащите, вставьте (Ctrl+V) или выберите файл</p><p className="text-white/40 text-[13px] mt-1">JPG, PNG, WEBP · до 20 МБ</p><span className="mt-6 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-7 py-3 rounded-xl">Выбрать фото</span>
                </div>
              ) : (
                <div>
                  <div className="max-w-sm mx-auto rounded-2xl border border-[#F5C800]/40 bg-[#242424] p-2">
                    <img src={photo} alt="фото" className="w-full rounded-xl block" />
                    <ResetButton onClick={() => setPhoto(null)} />
                  </div>
                  <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-7">
                    <SettingsGroup label="Нейросеть выполнит">
                      <div className="grid grid-cols-2 gap-2.5">
                        {CHIPS.map(([t, Icon]) => (
                          <div key={t} className="rounded-xl border border-white/[0.08] bg-[#242424] px-3.5 py-3 flex items-center gap-2.5">
                            <span className="w-8 h-8 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/30 flex items-center justify-center shrink-0"><Icon size={15} className="text-[#F5C800]" /></span>
                            <span className="text-[13px] font-medium text-white/80 leading-tight">{t}</span>
                          </div>
                        ))}
                      </div>
                    </SettingsGroup>
                    <SettingsGroup label="Формат результата"><FormatPicker value={format} onChange={setFormat} /></SettingsGroup>
                    <SettingsGroup label="Качество"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>
                  </motion.div>
                </div>
              )}
              <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fileToDataUrl(f, setPhoto); e.target.value = '' }} />
              <div className="flex justify-end mt-9"><GenerateButton dataGuide="cta" onClick={() => run()} disabled={!photo} icon={Sparkles}>Убрать фон · {cost} ★</GenerateButton></div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Фон удалён</h2><p className="text-white/50 text-sm mt-2">Готовое фото под стандарты маркетплейсов</p></div>
              <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="group relative mx-auto max-w-[440px] rounded-2xl overflow-hidden border border-white/[0.08] bg-white" style={{ aspectRatio: RATIO_CSS[format] }}>
                {result ? (
                  <button type="button" onClick={() => setZoom(result)} className="block w-full h-full cursor-zoom-in p-5" title="Открыть в полном размере">
                    <img src={result} alt="результат" className="w-full h-full object-contain" />
                    <span className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/55 backdrop-blur-md text-white/85 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity"><Maximize2 size={13} /> Открыть</span>
                  </button>
                ) : (
                  <div className="w-full h-full flex items-center justify-center"><ImageIcon size={28} className="text-black/20" /></div>
                )}
              </motion.div>
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
              <ResultActions onDownload={() => result && downloadImageAtRes(result, quality, `airoom-whitebg-${quality}.png`)} onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} retryLabel="Обработать ещё" />
            </motion.div>
          )}
        </div>
      </div>
      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} visual={loader.visual} onBack={() => navigate('/app')} />
      <ImageZoom src={zoom} onClose={() => setZoom(null)} alt="Фото без фона" />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
