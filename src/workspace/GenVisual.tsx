import { motion, AnimatePresence } from 'framer-motion'
import { ScanSearch, FileText, Wand2 } from 'lucide-react'

/* ── Визуализация работы нейросети в лоадере ──
   Вместо абстрактных кругов показываем, что реально происходит:
   • analyze — изображение (референс/товар) «сканируется»: бегущая линия, сетка, рамка-прицел;
   • prompt  — готовится промт: настоящий текст промта, размытый, с бегущей подсветкой;
   • render  — кадр «проявляется»: изображение товара (или абстрактный холст) собирается из плиток. */

export type GenPhase = 'analyze' | 'prompt' | 'render'
export interface GenVisualState { phase: GenPhase; image?: string | null; promptText?: string }

const ACCENT = '#F5C800'
const PHASE_BADGE: Record<GenPhase, { icon: typeof ScanSearch; label: string }> = {
  analyze: { icon: ScanSearch, label: 'АНАЛИЗ ИЗОБРАЖЕНИЯ' },
  prompt: { icon: FileText, label: 'СОСТАВЛЯЕМ ПРОМТ' },
  render: { icon: Wand2, label: 'ГЕНЕРАЦИЯ' },
}

/* рамка-прицел по углам */
function Corners() {
  const c = 'absolute w-6 h-6 border-[#F5C800]'
  return (
    <>
      <span className={`${c} top-2 left-2 border-t-2 border-l-2 rounded-tl-md`} />
      <span className={`${c} top-2 right-2 border-t-2 border-r-2 rounded-tr-md`} />
      <span className={`${c} bottom-2 left-2 border-b-2 border-l-2 rounded-bl-md`} />
      <span className={`${c} bottom-2 right-2 border-b-2 border-r-2 rounded-br-md`} />
    </>
  )
}

/* фаза analyze: изображение под «сканером» */
function Analyze({ image }: { image?: string | null }) {
  return (
    <div className="relative w-full h-full">
      {image
        ? <img src={image} alt="" className="w-full h-full object-cover" />
        : <div className="w-full h-full bg-[#242424]" />}
      {/* сетка поверх */}
      <div className="absolute inset-0" style={{ backgroundImage: 'linear-gradient(rgba(245,200,0,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(245,200,0,0.07) 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
      <div className="absolute inset-0 bg-black/25" />
      {/* бегущая скан-линия со шлейфом */}
      <motion.div className="absolute inset-x-0 h-16 pointer-events-none" style={{ background: `linear-gradient(180deg, transparent, ${ACCENT}22 60%, ${ACCENT}55)` }}
        animate={{ top: ['-18%', '100%'] }} transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.div className="absolute inset-x-0 h-[2px] pointer-events-none" style={{ background: ACCENT, boxShadow: `0 0 14px 2px ${ACCENT}` }}
        animate={{ top: ['-2%', '116%'] }} transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }} />
      {/* всплывающие «точки интереса» */}
      {[[22, 30], [68, 22], [40, 62], [76, 70]].map(([x, y], i) => (
        <motion.span key={i} className="absolute w-3.5 h-3.5 rounded-full border-2 pointer-events-none" style={{ left: `${x}%`, top: `${y}%`, borderColor: ACCENT }}
          animate={{ scale: [0.4, 1.25, 0.4], opacity: [0, 1, 0] }} transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.55 }} />
      ))}
      <Corners />
    </div>
  )
}

/* фаза prompt: настоящий (или плейсхолдерный) текст промта — размытый, с бегущей подсветкой */
function Prompt({ text }: { text?: string }) {
  const body = (text && text.trim().length > 40
    ? text
    : 'Create a professional product photo… premium lighting… composition grid… palette… typography… render quality ultra-high… aspect ratio locked… no artifacts… clean background… material texture…').slice(0, 900)
  return (
    <div className="relative w-full h-full bg-[#161616] p-4 overflow-hidden text-left">
      <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-[#F5C800]/75 select-none" style={{ filter: 'blur(3px)' }}>{body}</pre>
      {/* бегущая полоса «чтения» */}
      <motion.div className="absolute inset-y-0 w-28 pointer-events-none" style={{ background: `linear-gradient(90deg, transparent, ${ACCENT}18, transparent)` }}
        animate={{ left: ['-15%', '105%'] }} transition={{ duration: 1.9, repeat: Infinity, ease: 'linear' }} />
      {/* печатающийся курсор снизу */}
      <div className="absolute bottom-3 left-4 flex items-center gap-1.5">
        <span className="font-mono text-[11px] text-[#F5C800]">prompt.build</span>
        <motion.span className="w-[7px] h-[13px] bg-[#F5C800]" animate={{ opacity: [1, 0, 1] }} transition={{ duration: 0.9, repeat: Infinity }} />
      </div>
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg, transparent 55%, #161616 96%)' }} />
      <Corners />
    </div>
  )
}

/* фаза render: кадр «проявляется» из плиток; без изображения — абстрактный холст */
function Render({ image }: { image?: string | null }) {
  const tiles = Array.from({ length: 25 })
  return (
    <div className="relative w-full h-full bg-[#242424]">
      {image && <img src={image} alt="" className="w-full h-full object-cover" style={{ filter: 'saturate(1.05)' }} />}
      {/* мозаика, открывающая кадр волной */}
      <div className="absolute inset-0 grid grid-cols-5 grid-rows-5">
        {tiles.map((_, i) => (
          <motion.span key={i} className="block" style={{ background: '#1c1c1c' }}
            animate={{ opacity: [1, 0.15, 1] }}
            transition={{ duration: 2.6, repeat: Infinity, delay: ((i % 5) + Math.floor(i / 5)) * 0.14, ease: 'easeInOut' }} />
        ))}
      </div>
      {/* диагональный блик */}
      <motion.div className="absolute -inset-y-6 w-40 rotate-12 pointer-events-none" style={{ background: `linear-gradient(90deg, transparent, ${ACCENT}20, transparent)` }}
        animate={{ left: ['-30%', '115%'] }} transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }} />
      <Corners />
    </div>
  )
}

export default function GenVisual({ phase, image, promptText }: GenVisualState) {
  const B = PHASE_BADGE[phase]
  return (
    <div className="relative w-[300px] sm:w-[340px] aspect-square rounded-2xl overflow-hidden border border-white/[0.1] shadow-2xl bg-[#242424]">
      <AnimatePresence mode="wait">
        <motion.div key={phase} initial={{ opacity: 0, scale: 1.02 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} className="absolute inset-0">
          {phase === 'analyze' ? <Analyze image={image} /> : phase === 'prompt' ? <Prompt text={promptText} /> : <Render image={image} />}
        </motion.div>
      </AnimatePresence>
      {/* бейдж фазы */}
      <motion.div key={`b-${phase}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
        className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md border border-[#F5C800]/30 px-3 py-1.5">
        <B.icon size={12} className="text-[#F5C800]" />
        <span className="text-[10px] font-bold tracking-widest text-[#F5C800]">{B.label}</span>
      </motion.div>
    </div>
  )
}
