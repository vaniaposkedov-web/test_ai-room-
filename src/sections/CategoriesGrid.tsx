import { useEffect, useRef, useState } from 'react'
import { motion, useInView, useReducedMotion } from 'framer-motion'
import { ArrowUpRight, ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react'

/* ─────────────────────────────────
   Data
───────────────────────────────── */
interface Category {
  id: string
  label: string
  hint: string
  img: string
}

const CATEGORIES: Category[] = [
  { id: 'clothing', label: 'Одежда', hint: '12 концепций · студия / интерьер / lookbook', img: '/landing/categories/clothing.jpg' },
  { id: 'jewelry', label: 'Ювелирные украшения', hint: 'Макро · мрамор · бархатные подложки', img: '/landing/categories/jewelry.jpg' },
  { id: 'drinks', label: 'Напитки', hint: 'Парящие капли · дымка · подача в кадре', img: '/landing/categories/drinks.jpg' },
  { id: 'pets', label: 'Зоотовары', hint: 'Лайфстайл-сцены с животными — без съёмки', img: '/landing/categories/pets.jpg' },
  { id: 'electronics', label: 'Электроника', hint: 'Тёмный фон · подсветка экрана · детализация', img: '/landing/categories/electronics.jpg' },
]

/* ─────────────────────────────────
   Single category card
───────────────────────────────── */
function CategoryCard({ category, index }: { category: Category; index: number }) {
  const [hover, setHover] = useState(false)
  const num = (index % CATEGORIES.length) + 1

  return (
    <div
      className="relative flex-shrink-0 w-[260px] sm:w-[300px]"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <motion.div
        initial={false}
        animate={{ y: hover ? -8 : 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 26 }}
        className="relative aspect-[3/4] rounded-3xl overflow-hidden bg-[#141414]"
        style={{
          border: hover ? '1px solid rgba(255,225,53,0.45)' : '1px solid rgba(255,255,255,0.08)',
          boxShadow: hover
            ? '0 24px 50px rgba(0,0,0,0.55), 0 0 40px rgba(255,225,53,0.10)'
            : '0 12px 32px rgba(0,0,0,0.35)',
          transition: 'border-color 0.35s, box-shadow 0.45s',
        }}
      >
        {/* Image */}
        <motion.img
          src={category.img}
          alt={category.label}
          initial={false}
          animate={{ scale: hover ? 1.07 : 1 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 w-full h-full object-cover"
        />

        {/* Gradient veil: чистая читаемость текста внизу, лёгкое затемнение сверху */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0a]/95 via-[#0a0a0a]/15 to-[#0a0a0a]/40" />

        {/* Top row: номер + стрелка */}
        <div className="absolute top-4 inset-x-4 flex items-center justify-between">
          <span className="flex items-center gap-1.5 bg-black/50 backdrop-blur-md border border-white/10 px-2.5 py-1 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FFE135]" />
            <span className="text-[10px] tracking-widest font-mono text-white/75">{String(num).padStart(2, '0')} / {String(CATEGORIES.length).padStart(2, '0')}</span>
          </span>
          <motion.span
            initial={false}
            animate={{
              backgroundColor: hover ? '#FFE135' : 'rgba(20,20,20,0.6)',
              color: hover ? '#262626' : 'rgba(255,255,255,0.6)',
              rotate: hover ? 0 : -45,
              scale: hover ? 1.08 : 1,
            }}
            transition={{ duration: 0.35 }}
            className="w-9 h-9 rounded-full backdrop-blur-md border border-white/10 flex items-center justify-center"
          >
            <ArrowUpRight size={15} strokeWidth={2.5} />
          </motion.span>
        </div>

        {/* Bottom info */}
        <div className="absolute bottom-0 inset-x-0 p-5">
          <motion.div
            initial={false}
            animate={{ scaleX: hover ? 1 : 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="h-[2px] w-10 mb-3 rounded-full bg-[#FFE135] origin-left"
            style={{ boxShadow: '0 0 12px rgba(255,225,53,0.6)' }}
          />
          <div className="font-display font-black text-white text-[21px] leading-tight tracking-tight">
            {category.label}
          </div>
          <motion.div
            initial={false}
            animate={{ opacity: hover ? 0.9 : 0.55 }}
            className="text-[11.5px] text-white/60 mt-1.5 leading-snug"
          >
            {category.hint}
          </motion.div>
        </div>
      </motion.div>
    </div>
  )
}

/* ─────────────────────────────────
   Section
───────────────────────────────── */
export default function CategoriesGrid() {
  const trackRef = useRef<HTMLDivElement>(null)
  const offset = useRef(0)
  const pausedRef = useRef(false)
  const headerRef = useRef(null)
  const headerInView = useInView(headerRef, { once: true, margin: '-80px' })
  const reduce = useReducedMotion() // не крутить ленту, если пользователь просит меньше движения

  // предзагрузка всех картинок категорий — бесшовная карусель без подгрузки
  useEffect(() => { CATEGORIES.forEach((c) => { const i = new Image(); i.src = c.img }) }, [])

  // Плавная GPU-лента (translate3d). Период цикла меряем ТОЧНО — как расстояние между
  // первой карточкой и её дублем (offsetLeft): scrollWidth/2 не учитывает gap и паддинги,
  // из-за чего на каждом «перематывании» появлялись пустые места и рывки.
  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    let raf = 0
    let last = performance.now()
    let period = 0
    const SPEED = reduce ? 0 : 55 // px / sec

    const measure = () => {
      const kids = track.children
      period = kids.length > CATEGORIES.length
        ? (kids[CATEGORIES.length] as HTMLElement).offsetLeft - (kids[0] as HTMLElement).offsetLeft
        : track.scrollWidth / 2
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(track)

    const tick = (t: number) => {
      const dt = Math.min((t - last) / 1000, 0.05)
      last = t
      if (!pausedRef.current) offset.current += SPEED * dt
      if (period > 0) offset.current = ((offset.current % period) + period) % period
      track.style.transform = `translate3d(${-offset.current}px,0,0)`
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [reduce])

  // Стрелки: плавный сдвиг ровно на одну карточку (ширина + gap), затем авто-скролл
  const tweenBy = (dx: number) => {
    pausedRef.current = true
    const start = offset.current
    const target = start + dx
    const t0 = performance.now()
    const dur = 500
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur)
      const ease = 1 - Math.pow(1 - k, 3)
      offset.current = start + (target - start) * ease
      if (k < 1) requestAnimationFrame(step)
      else setTimeout(() => (pausedRef.current = false), 500)
    }
    requestAnimationFrame(step)
  }

  // Дубль набора — бесшовный цикл
  const loop = [...CATEGORIES, ...CATEGORIES]

  return (
    <section id="categories" className="relative pt-6 pb-24 overflow-hidden">
      {/* CSS grid background */}
      <div
        className="absolute inset-0 pointer-events-none opacity-90"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <div className="absolute top-10 right-10 w-[420px] h-[420px] rounded-full bg-[#FFE135]/[0.035] blur-3xl pointer-events-none" />

      {/* Header */}
      <div ref={headerRef} className="max-w-6xl mx-auto px-6 mb-10 relative z-10">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={headerInView ? { opacity: 1, y: 0 } : {}}
              className="badge mb-5"
            >
              <LayoutGrid size={11} />
              Категории товаров
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 20 }}
              animate={headerInView ? { opacity: 1, y: 0 } : {}}
              transition={{ delay: 0.1 }}
              className="font-display text-4xl md:text-5xl font-black text-white tracking-tight max-w-[640px]"
            >
              Работаем со <span className="text-gradient">всеми нишами</span> — от одежды до электроники
            </motion.h2>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={headerInView ? { opacity: 1, y: 0 } : {}}
            transition={{ delay: 0.18 }}
            className="flex items-center gap-2"
          >
            <button
              onClick={() => tweenBy(-320)}
              aria-label="Назад"
              className="w-11 h-11 rounded-full bg-[#1A1A1A] border border-white/10 flex items-center justify-center hover:border-[#FFE135]/40 hover:text-[#FFE135] text-white/55 transition-colors"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              onClick={() => tweenBy(320)}
              aria-label="Вперёд"
              className="w-11 h-11 rounded-full bg-[#FFE135] text-[#262626] flex items-center justify-center hover:scale-105 transition-transform shadow-[0_0_24px_rgba(255,225,53,0.35)]"
            >
              <ChevronRight size={18} />
            </button>
          </motion.div>
        </div>
      </div>

      {/* Horizontal marquee */}
      <div
        className="relative z-10 overflow-hidden"
        onMouseEnter={() => (pausedRef.current = true)}
        onMouseLeave={() => (pausedRef.current = false)}
      >
        {/* py даёт место для подъёма карточек при ховере, чтобы тень не обрезалась */}
        <div
          ref={trackRef}
          className="flex gap-5 w-max px-6 py-10 will-change-transform"
        >
          {loop.map((cat, i) => (
            <CategoryCard key={`${cat.id}-${i}`} category={cat} index={i} />
          ))}
        </div>

        {/* Edge fade — мягкое растворение по краям */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-20 sm:w-32 bg-gradient-to-r from-[#262626] via-[#262626]/70 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-20 sm:w-32 bg-gradient-to-l from-[#262626] via-[#262626]/70 to-transparent" />
      </div>
    </section>
  )
}
