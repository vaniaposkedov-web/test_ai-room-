import { motion, AnimatePresence } from 'framer-motion'
import { ScanSearch, FileText, Wand2, Palette, LayoutGrid, Search } from 'lucide-react'

/* ── Визуализация работы нейросети в лоадере ──
   Вертикальная карточка (3:4) с мягкими краями; фазы сменяются «переворотом карточки»:
   • analyze — изображение изучается: плавающая ЛУПА с увеличением, скан-линия;
   • palette — считываются палитра и свет: колонки-свотчи;
   • prompt  — готовится промт: настоящий текст, размытый, с бегущей подсветкой;
   • compose — строится композиция кадра: сетка третей, живые направляющие;
   • render  — кадр «проявляется» из мозаики. */

export type GenPhase = 'analyze' | 'palette' | 'prompt' | 'compose' | 'render'
export interface GenVisualState { phase: GenPhase; image?: string | null; promptText?: string; renderImage?: string | null }

const ACCENT = '#F5C800'
const BADGE: Record<GenPhase, { icon: typeof ScanSearch; label: string }> = {
  analyze: { icon: ScanSearch, label: 'АНАЛИЗ ИЗОБРАЖЕНИЯ' },
  palette: { icon: Palette, label: 'ПАЛИТРА И СВЕТ' },
  prompt: { icon: FileText, label: 'СОСТАВЛЯЕМ ПРОМТ' },
  compose: { icon: LayoutGrid, label: 'КОМПОЗИЦИЯ КАДРА' },
  render: { icon: Wand2, label: 'ГЕНЕРАЦИЯ' },
}

/* ── Авто-таймлайн фаз ──
   Фазы идут сами по расписанию: analyze → palette → prompt → compose → render.
   Первые 4 фазы занимают ~55 % ожидаемого времени (eta), «Генерация» — остаток,
   чтобы она НЕ занимала половину экрана (по просьбе клиента).
   apply — коллбэк установки визуального состояния; setPrompt — подставить реальный
   текст промта, когда он вернулся с анализа (фаза «prompt» подхватит его при показе). */
/* фаза «prompt» (Составляем промт) убрана — оставшиеся идут ЦИКЛИЧНО, пока идёт генерация */
const SEQ: GenPhase[] = ['analyze', 'palette', 'compose', 'render']
const PHASE_STEP = 2200 // сколько держится каждая фаза до столкновения-перелистывания
export interface PhaseTimeline { setPrompt: (t: string) => void; stop: () => void }
export function playPhases(
  apply: (v: GenVisualState) => void,
  opts: { inspect?: string | null; render?: string | null; eta?: number },
): PhaseTimeline {
  const renderImg = opts.render ?? opts.inspect
  const imgFor = (ph: GenPhase) => (ph === 'render' ? renderImg : opts.inspect)
  let i = 0
  apply({ phase: SEQ[0], image: imgFor(SEQ[0]) })
  // бесконечный цикл фаз: analyze → palette → compose → render → analyze → …
  const iv = window.setInterval(() => {
    i = (i + 1) % SEQ.length
    apply({ phase: SEQ[i], image: imgFor(SEQ[i]) })
  }, PHASE_STEP)
  return {
    setPrompt: () => {}, // фаза промта убрана — метод оставлен для совместимости вызовов
    stop: () => clearInterval(iv),
  }
}

/* фаза analyze: лупа скользит по изображению и «увеличивает» его */
function Analyze({ image }: { image?: string | null }) {
  // траектория лупы и синхронная позиция увеличенного фона (проценты совпадают)
  const XS = ['18%', '62%', '30%', '66%', '18%']
  const YS = ['16%', '30%', '58%', '72%', '16%']
  const BG = ['18% 16%', '62% 30%', '30% 58%', '66% 72%', '18% 16%']
  return (
    <div className="relative w-full h-full">
      {image ? <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <div className="absolute inset-0 bg-[#242424]" />}
      <div className="absolute inset-0 bg-black/30" />
      {/* мягкая скан-линия */}
      <motion.div className="absolute inset-x-0 h-14 pointer-events-none" style={{ background: `linear-gradient(180deg, transparent, ${ACCENT}1e 60%, ${ACCENT}3d)`, filter: 'blur(2px)' }}
        animate={{ top: ['-16%', '104%'] }} transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }} />
      {/* лупа: линза с увеличенным фрагментом изображения */}
      <motion.div className="absolute w-[88px] h-[88px] -ml-[44px] -mt-[44px] pointer-events-none"
        animate={{ left: XS, top: YS }} transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}>
        <motion.div className="w-full h-full rounded-full overflow-hidden"
          style={{ border: `2px solid ${ACCENT}cc`, boxShadow: `0 6px 26px rgba(0,0,0,0.55), 0 0 18px ${ACCENT}44, inset 0 0 8px rgba(0,0,0,0.35)`, backgroundImage: image ? `url(${image})` : undefined, backgroundColor: '#2a2a2a', backgroundSize: '320% 320%' }}
          animate={{ backgroundPosition: BG }} transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }} />
        {/* ручка лупы */}
        <span className="absolute -bottom-4 -right-3 w-8 h-2.5 rounded-full rotate-45" style={{ background: `${ACCENT}cc`, boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }} />
        <span className="absolute top-2.5 left-4 w-6 h-3 rounded-full rotate-[-24deg] bg-white/35" style={{ filter: 'blur(2px)' }} />
      </motion.div>
      {/* значок-подсказка */}
      <motion.span className="absolute bottom-3 right-3 text-[#F5C800]/70" animate={{ opacity: [0.4, 1, 0.4] }} transition={{ duration: 1.8, repeat: Infinity }}><Search size={15} /></motion.span>
    </div>
  )
}

/* фаза palette: из кадра «вытягиваются» цвета — вертикальные свотчи */
function PalettePhase({ image }: { image?: string | null }) {
  const cols = ['#F5C800', '#e8e2d4', '#4a4a4a', '#8a6d3b', '#1f1f1f']
  return (
    <div className="relative w-full h-full">
      {image ? <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'blur(5px) saturate(1.15)' }} /> : <div className="absolute inset-0 bg-[#242424]" />}
      <div className="absolute inset-0 bg-black/45" />
      <div className="absolute inset-x-5 bottom-6 top-14 flex gap-2.5 items-end">
        {cols.map((c, i) => (
          <motion.div key={i} className="flex-1 rounded-xl" style={{ background: `linear-gradient(180deg, ${c}f0, ${c}90)`, boxShadow: `0 6px 18px rgba(0,0,0,0.35)` }}
            initial={{ height: '12%' }} animate={{ height: ['12%', `${46 + i * 9}%`, '30%', `${52 + ((i * 13) % 22)}%`] }}
            transition={{ duration: 3.2, repeat: Infinity, repeatType: 'mirror', delay: i * 0.18, ease: 'easeInOut' }} />
        ))}
      </div>
      {/* блик света */}
      <motion.div className="absolute -inset-y-4 w-24 rotate-12 pointer-events-none" style={{ background: `linear-gradient(90deg, transparent, #ffffff22, transparent)`, filter: 'blur(3px)' }}
        animate={{ left: ['-25%', '110%'] }} transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }} />
    </div>
  )
}

/* фаза prompt: настоящий (или плейсхолдерный) текст промта — размытый, с бегущей подсветкой */
function Prompt({ text }: { text?: string }) {
  const body = (text && text.trim().length > 40
    ? text
    : 'Create a professional product photo… premium lighting… composition grid… palette… typography… render quality ultra-high… aspect ratio locked… no artifacts… clean background… material texture… soft shadows… camera angle…').slice(0, 1100)
  return (
    <div className="relative w-full h-full bg-[#181818] p-4 overflow-hidden text-left">
      <pre className="whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-[#F5C800]/70 select-none" style={{ filter: 'blur(3px)' }}>{body}</pre>
      <motion.div className="absolute inset-y-0 w-24 pointer-events-none" style={{ background: `linear-gradient(90deg, transparent, ${ACCENT}16, transparent)`, filter: 'blur(1px)' }}
        animate={{ left: ['-15%', '105%'] }} transition={{ duration: 1.9, repeat: Infinity, ease: 'linear' }} />
      <div className="absolute bottom-3 left-4 flex items-center gap-1.5">
        <span className="font-mono text-[11px] text-[#F5C800]">prompt.build</span>
        <motion.span className="w-[7px] h-[13px] bg-[#F5C800]" animate={{ opacity: [1, 0, 1] }} transition={{ duration: 0.9, repeat: Infinity }} />
      </div>
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg, transparent 55%, #181818 96%)' }} />
    </div>
  )
}

/* фаза compose: сетка третей и «примеряющиеся» блоки композиции */
function Compose({ image }: { image?: string | null }) {
  return (
    <div className="relative w-full h-full">
      {image ? <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'blur(2px) brightness(0.8)' }} /> : <div className="absolute inset-0 bg-[#242424]" />}
      <div className="absolute inset-0 bg-black/25" />
      {/* сетка третей */}
      {['33.3%', '66.6%'].map((p) => (
        <motion.span key={`v${p}`} className="absolute inset-y-3 w-px" style={{ left: p, background: `${ACCENT}55`, filter: 'blur(0.5px)' }}
          animate={{ opacity: [0.2, 0.8, 0.2] }} transition={{ duration: 2.4, repeat: Infinity }} />
      ))}
      {['33.3%', '66.6%'].map((p) => (
        <motion.span key={`h${p}`} className="absolute inset-x-3 h-px" style={{ top: p, background: `${ACCENT}55`, filter: 'blur(0.5px)' }}
          animate={{ opacity: [0.2, 0.8, 0.2] }} transition={{ duration: 2.4, repeat: Infinity, delay: 0.5 }} />
      ))}
      {/* блоки-плашки будущего макета */}
      {[{ l: '10%', t: '10%', w: '46%', h: '10%' }, { l: '10%', t: '66%', w: '58%', h: '8%' }, { l: '10%', t: '78%', w: '38%', h: '7%' }].map((b, i) => (
        <motion.div key={i} className="absolute rounded-lg" style={{ left: b.l, top: b.t, width: b.w, height: b.h, background: '#ffffff14', border: `1px solid ${ACCENT}33`, backdropFilter: 'blur(3px)' }}
          animate={{ opacity: [0, 1, 1, 0.4], x: [10, 0, 0, 0] }} transition={{ duration: 3.4, repeat: Infinity, delay: i * 0.5 }} />
      ))}
    </div>
  )
}

/* фаза render: кадр «проявляется» из мозаики */
function Render({ image }: { image?: string | null }) {
  const tiles = Array.from({ length: 24 })
  return (
    <div className="relative w-full h-full bg-[#242424]">
      {image && <img src={image} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'saturate(1.05)' }} />}
      <div className="absolute inset-0 grid grid-cols-4 grid-rows-6">
        {tiles.map((_, i) => (
          <motion.span key={i} className="block" style={{ background: '#1c1c1c' }}
            animate={{ opacity: [1, 0.12, 1] }}
            transition={{ duration: 2.8, repeat: Infinity, delay: ((i % 4) + Math.floor(i / 4)) * 0.16, ease: 'easeInOut' }} />
        ))}
      </div>
      <motion.div className="absolute -inset-y-6 w-32 rotate-12 pointer-events-none" style={{ background: `linear-gradient(90deg, transparent, ${ACCENT}1c, transparent)`, filter: 'blur(2px)' }}
        animate={{ left: ['-30%', '115%'] }} transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }} />
    </div>
  )
}

/* ── «Столкновение» при смене фазы ──
   Два двойника карточки вылетают в стороны и с размаху сходятся обратно к центру;
   в момент удара — вспышка-кольцо. Центральная карточка синхронно раскручивается
   (см. её keyframes ниже), поэтому кажется, что удар «раскрутил» новую фазу. */
function Clash() {
  return (
    <>
      {[-1, 1].map((d) => (
        <motion.div key={d} className="absolute inset-0 rounded-[26px] pointer-events-none"
          style={{ border: `1px solid ${ACCENT}55`, background: `${ACCENT}0e`, boxShadow: '0 18px 44px rgba(0,0,0,0.4)', filter: 'blur(0.6px)', transformOrigin: 'center' }}
          initial={{ x: 0, opacity: 0, scale: 1, rotateZ: 0 }}
          // спокойно расходятся и «висят» по бокам, затем в самом конце резко схлопываются к центру
          animate={{ x: [0, d * 122, d * 122, 0], opacity: [0, 0.4, 0.42, 0], scale: [1, 0.98, 0.97, 0.82], rotateZ: [0, d * 7, d * 7, 0] }}
          transition={{ duration: 0.95, times: [0, 0.42, 0.82, 1], ease: ['easeOut', 'linear', 'easeIn'] }} />
      ))}
      {/* вспышка-кольцо — только в момент удара (последние ~15 %) */}
      <motion.div className="absolute -inset-2.5 rounded-[32px] pointer-events-none"
        style={{ boxShadow: `0 0 26px 5px ${ACCENT}`, border: `2px solid ${ACCENT}` }}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: [0, 0, 0.8, 0], scale: [0.9, 0.9, 1.16, 1.34] }}
        transition={{ duration: 0.95, times: [0, 0.84, 0.94, 1], ease: 'easeOut' }} />
    </>
  )
}

export default function GenVisual({ phase, image, promptText }: GenVisualState) {
  const B = BADGE[phase]
  const body = phase === 'analyze' ? <Analyze image={image} />
    : phase === 'palette' ? <PalettePhase image={image} />
      : phase === 'prompt' ? <Prompt text={promptText} />
        : phase === 'compose' ? <Compose image={image} />
          : <Render image={image} />
  return (
    <div className="relative" style={{ perspective: 1100 }}>
      {/* мягкое свечение позади — вместо чётких рамок */}
      <div className="absolute -inset-5 rounded-[36px] pointer-events-none" style={{ background: `radial-gradient(60% 60% at 50% 45%, ${ACCENT}17, transparent 75%)`, filter: 'blur(14px)' }} />
      <div className="relative w-[216px] sm:w-[236px] aspect-[3/4]" style={{ transformStyle: 'preserve-3d' }}>
        <AnimatePresence>
          {/* двойники, летящие на столкновение (проигрывается на каждой смене фазы) */}
          <Clash key={`clash-${phase}`} />
          {/* центральная карточка: подрастает и «раскручивается» ударом, открывая новую фазу */}
          <motion.div key={phase}
            className="absolute inset-0 rounded-[26px] overflow-hidden"
            style={{ border: '1px solid rgba(255,255,255,0.06)', boxShadow: '0 22px 60px rgba(0,0,0,0.5)', transformStyle: 'preserve-3d', backfaceVisibility: 'hidden' }}
            initial={{ rotateY: 90, scale: 0.92, opacity: 0.55 }}
            // почти всё время стоит ребром (спокойно), затем в последние ~20 % быстро раскручивается
            // ударом с лёгким «наплывом» (scale 1.12) и мягко оседает
            animate={{ rotateY: [90, 90, 90, 20, 0], scale: [0.92, 0.92, 0.92, 1.12, 1], opacity: [0.55, 0.85, 0.85, 1, 1] }}
            exit={{ opacity: 0, scale: 0.86, transition: { duration: 0.2 } }}
            transition={{ duration: 0.95, times: [0, 0.5, 0.8, 0.93, 1], ease: 'easeOut' }}>
            {body}
            {/* лёгкая внутренняя дымка по краям — края «тают», без резкой рамки */}
            <div className="absolute inset-0 pointer-events-none rounded-[26px]" style={{ boxShadow: 'inset 0 0 26px 10px rgba(28,28,28,0.55)' }} />
            {/* бейдж фазы — появляется после удара */}
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.85 }}
              className="absolute top-2.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md px-3 py-1.5" style={{ border: `1px solid ${ACCENT}2e` }}>
              <B.icon size={11} className="text-[#F5C800]" />
              <span className="text-[9px] font-bold tracking-[0.14em] text-[#F5C800] whitespace-nowrap">{B.label}</span>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
