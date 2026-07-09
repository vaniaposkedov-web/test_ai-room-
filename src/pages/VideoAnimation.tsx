import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Clapperboard, Film, ImageUp, Wand2, Shirt, Sparkles, Clock } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolTotalCost } from '@/workspace/tools'
import { createVideo, videoStatus, videoContentUrl, hasAIKey } from '@/lib/ai'
import { syncBalance } from '@/lib/auth'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl, useImageDrop, downloadUrl,
  RATIO_CSS, FeedbackModal, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Настройка', icon: Clapperboard }, { n: 2, label: 'Результат', icon: Film }]
const MSGS = ['Отправляем задачу нейросети…', 'Kling анализирует кадр…', 'Строим траекторию движения…', 'Рендерим видео (это небыстро)…', 'Кодируем финальный ролик…', 'Ещё немного — доводим детали…']
const MODES = [
  { id: 'prompt', label: 'По промту', icon: Wand2, desc: 'Анимация по вашему описанию' },
  { id: 'clothing', label: 'Анимация одежды', icon: Shirt, desc: 'Лёгкое движение ткани и складок' },
] as const
const DURATIONS = [5, 10] as const

export default function VideoAnimation() {
  const s = useStudio()
  const tool = getTool('tool-5')
  const unit = toolTotalCost('tool-5') // цена за клип до 5 сек (этап правится в админке)
  const [step, setStep] = useState(1)
  const [photo, setPhoto] = useState<string | null>(null)
  const [mode, setMode] = useState<'prompt' | 'clothing'>('prompt')
  const [prompt, setPrompt] = useState('')
  const [format, setFormat] = useState<Format>('9:16')
  const [duration, setDuration] = useState<(typeof DURATIONS)[number]>(5)
  const [result, setResult] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const pollRef = useRef(0)
  const loader = useLoader(MSGS)
  const cost = duration === 10 ? unit * 2 : unit
  useEffect(() => { s.setTool('tool-5') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])
  const { dropProps, isOver } = useImageDrop((f) => fileToDataUrl(f, setPhoto), !!photo)
  useEffect(() => () => window.clearTimeout(pollRef.current), [])

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!photo || !hasAIKey()) { s.setToast({ text: 'Загрузите фото товара', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-5', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start('Создаём видео…', duration === 10 ? 200 : 140)
    const modeClause = mode === 'clothing' ? ' Передай ощущение анимации одежды: лёгкое движение ткани, развевающиеся складки, естественная динамика.' : prompt ? ` Сцена движения: ${prompt}.` : ''
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    const p = buildPrompt('tool-5', { type: '', category: '', specs: [], text: prompt, format, styleMode: 'inspire', hasRef: false }) + modeClause + fbc

    try {
      const job = await createVideo({ prompt: p, image: photo, duration, aspect: format })
      const t0 = Date.now()
      const poll = async (): Promise<void> => {
        if (Date.now() - t0 > 9 * 60_000) throw new Error('TIMEOUT')
        const st = await videoStatus(job.id)
        if (st.status === 'completed' && st.url) {
          if (typeof st.balance === 'number') syncBalance(st.balance)
          const url = videoContentUrl(st.url)
          loader.stop(); setResult(url)
          setGenId(s.addGeneration({ toolId: 'tool-5', toolName: tool.name, kind: 'image', video: url, meta: { format, duration } }))
          s.endBgGen(true)
          setStep(2); s.setToast({ text: 'Видео готово!', icon: 'sparkles' })
          return
        }
        if (st.status === 'failed') { loader.stop(); s.cancelBgGen(); s.setToast({ text: st.message || 'Не удалось сгенерировать видео — средства не списаны', icon: 'cpu' }); return }
        await new Promise((r) => { pollRef.current = window.setTimeout(r, 5000) })
        return poll()
      }
      await poll()
    } catch (e) {
      loader.stop(); s.cancelBgGen()
      const msg = (e as Error & { code?: string }).code === 'INSUFFICIENT' ? 'Недостаточно звёзд — пополните баланс' : (e as Error).message === 'TIMEOUT' ? 'Генерация затянулась — попробуйте позже' : (e as Error).message || 'Не удалось запустить видео'
      s.setToast({ text: msg, icon: 'cpu' })
    }
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setPhoto(null); setResult(null); if (input.current) input.current.value = '' }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-5" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Оживите фото товара</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Настоящее видео из вашего фото — для Stories, Reels и карточки маркетплейса</p></div>
              {!photo ? (
                <div data-guide="main" {...dropProps} onClick={() => input.current?.click()} className={`rounded-2xl border-2 border-dashed transition-colors py-14 flex flex-col items-center text-center cursor-pointer ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.1]' : 'border-[#F5C800]/30 hover:border-[#F5C800]/60 bg-[#F5C800]/[0.03]'}`}>
                  <ImageUp size={56} className="text-[#F5C800]/80 mb-4" /><p className="font-['Unbounded'] font-bold text-xl sm:text-2xl">Загрузите фото товара</p><p className="text-white/50 text-[15px] mt-2">Перетащите, вставьте (Ctrl+V) или выберите</p><p className="text-white/40 text-[13px] mt-1">Станет первым кадром видео · JPG, PNG, WEBP</p><span className="mt-6 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-7 py-3 rounded-xl">Выбрать фото</span>
                </div>
              ) : (
                <div>
                  {/* фото — область по размеру самой фотки (без пустого места), кнопка «Сбросить» как везде */}
                  <div className="max-w-sm mx-auto rounded-2xl border border-[#F5C800]/40 bg-[#242424] p-2">
                    <img src={photo} alt="фото" className="w-full rounded-xl block" />
                    <ResetButton onClick={() => setPhoto(null)} />
                  </div>
                  <SettingsGroup label="Режим анимации">
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {MODES.map((m) => { const on = mode === m.id; return (
                        <button key={m.id} onClick={() => setMode(m.id)} className="flex items-center gap-3 rounded-2xl border p-4 text-left transition-colors" style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#242424' }}>
                          <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: on ? '#F5C800' : '#2e2e2e', color: on ? '#111' : 'rgba(255,255,255,0.6)' }}><m.icon size={18} /></span>
                          <span><span className="block text-[14px] font-semibold">{m.label}</span><span className="block text-[12px] text-white/45">{m.desc}</span></span>
                        </button>
                      ) })}
                    </div>
                  </SettingsGroup>
                  <SettingsGroup label="Формат видео"><FormatPicker value={format} onChange={setFormat} formats={['9:16', '1:1', '16:9']} /></SettingsGroup>
                  <SettingsGroup label="Длительность">
                    <div className="flex flex-wrap justify-center gap-2.5 sm:flex-nowrap">
                      {DURATIONS.map((d) => { const on = duration === d; return (
                        <button key={d} onClick={() => setDuration(d)} className="relative w-[112px] sm:w-auto sm:flex-1 sm:min-w-0 sm:max-w-[160px] rounded-2xl border py-3.5 flex flex-col items-center justify-center gap-1 transition-colors" style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#242424' }}>
                          <span className="flex items-center gap-1.5 font-['Unbounded'] font-bold text-[15px]" style={{ color: on ? '#F5C800' : 'rgba(255,255,255,0.8)' }}><Clock size={14} /> {d} сек</span>
                          <span className="text-[11px] text-white/40">{(d === 10 ? unit * 2 : unit)} ★</span>
                        </button>
                      ) })}
                    </div>
                  </SettingsGroup>
                  {mode === 'prompt' && (
                    <SettingsGroup label="Описание движения"><textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="Например: камера медленно облетает товар, мягкий свет, лёгкое вращение…" className="w-full rounded-2xl border border-white/[0.08] bg-[#242424] p-4 resize-none outline-none text-[15px] placeholder:text-white/30" /></SettingsGroup>
                  )}
                </div>
              )}
              <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fileToDataUrl(f, setPhoto); e.target.value = '' }} />
              <div className="flex justify-end mt-9"><GenerateButton onClick={() => run()} disabled={!photo || (mode === 'prompt' && !prompt.trim())} icon={Sparkles}>Создать видео · {cost} ★</GenerateButton></div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Видео готово</h2><p className="text-white/50 text-sm mt-2">{duration} секунд · {format}</p></div>
              <div className="relative mx-auto max-w-[360px] rounded-2xl overflow-hidden border border-white/[0.08] bg-black" style={{ aspectRatio: RATIO_CSS[format] }}>
                {result && <video key={result} src={result} controls autoPlay muted loop playsInline className="w-full h-full object-cover" />}
                <span className="absolute top-3 left-3 z-10 flex items-center gap-1.5 rounded-lg bg-black/50 px-2.5 py-1 text-[10px] tracking-wider text-[#F5C800] pointer-events-none"><Film size={11} /> AI VIDEO</span>
              </div>
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
              <ResultActions onDownload={() => result && downloadUrl(result, 'airoom-video.mp4')} downloadLabel="Скачать MP4" onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} />
            </motion.div>
          )}
        </div>
      </div>
      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
