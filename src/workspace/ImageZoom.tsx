/* ─────────────────────────────────
   Модальное окно просмотра сгенерированного изображения.
   Лейаут (фокус на результате):
   • затемнённый фон с блюром — клик по пустой области вокруг фото закрывает;
   • крестик строго в правом верхнем углу (hover-подсветка), закрытие по Esc;
   • фото по центру, сохраняет пропорции (object-contain), занимает максимум места;
   • снизу по центру — целевые действия «Скачать» (акцент) и «Поделиться».
   Бонус-зум жестами: колесо к курсору, двойной клик, пинч; панорама перетаскиванием.
   Подключается к любому результату: <ImageZoom src={url} onClose={…} name="…" />
───────────────────────────────── */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Download, Share2, Maximize2 } from 'lucide-react'

const MIN = 1
const MAX = 6
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const defaultName = () => `ai-generation-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.png`

interface View { s: number; x: number; y: number }

function Viewer({ src, onClose, onDownload, onShare, name, alt }: {
  src: string; onClose: () => void; onDownload?: () => void; onShare?: () => void; name?: string; alt: string
}) {
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 })
  const [shared, setShared] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinch = useRef<{ dist: number; s0: number } | null>(null)
  const moved = useRef(false)          // был ли drag/pinch — чтобы не закрыть окно по «клику» после перетаскивания
  const [grabbing, setGrabbing] = useState(false)

  const center = () => {
    const r = boxRef.current?.getBoundingClientRect()
    return r ? { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height } : null
  }
  const clampView = (v: View): View => {
    const r = boxRef.current?.getBoundingClientRect()
    if (!r || v.s <= 1) return { s: v.s, x: 0, y: 0 }
    const limX = (r.width * (v.s - 1)) / 2 + 40
    const limY = (r.height * (v.s - 1)) / 2 + 40
    return { s: v.s, x: clamp(v.x, -limX, limX), y: clamp(v.y, -limY, limY) }
  }

  // зум к экранной точке (px,py): точка под курсором/пальцами остаётся на месте
  const zoomToAbs = (target: number, px: number, py: number) => {
    const c = center(); if (!c) return
    setView((v) => {
      const ns = clamp(target, MIN, MAX)
      if (ns <= 1) return { s: 1, x: 0, y: 0 }
      const k = ns / v.s
      const dx = px - c.cx, dy = py - c.cy
      return clampView({ s: ns, x: dx - (dx - v.x) * k, y: dy - (dy - v.y) * k })
    })
  }
  const zoomBy = (ratio: number, px?: number, py?: number) => {
    const c = center(); if (!c) return
    zoomToAbs((boxRef.current ? view.s : 1) * ratio, px ?? c.cx, py ?? c.cy)
  }
  const reset = () => setView({ s: 1, x: 0, y: 0 })

  // ESC + блокировка прокрутки фона
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  // нативный wheel-листенер (passive:false) — иначе preventDefault не сработает
  useEffect(() => {
    const el = boxRef.current; if (!el) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = false
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), s0: view.s }
    } else if (view.s > 1) setGrabbing(true)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId); if (!prev) return
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size >= 2 && pinch.current) {
      moved.current = true
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      zoomToAbs(pinch.current.s0 * (dist / pinch.current.dist), (a.x + b.x) / 2, (a.y + b.y) / 2)
    } else if (view.s > 1 && pointers.current.size === 1) {
      if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true
      setView((v) => clampView({ s: v.s, x: v.x + dx, y: v.y + dy }))
    }
  }
  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (pointers.current.size === 0) setGrabbing(false)
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    if (view.s > 1) reset(); else zoomToAbs(2.5, e.clientX, e.clientY)
  }
  // клик по пустой области (не по фото) и без предшествующего drag — закрыть
  const onBgClick = (e: React.MouseEvent) => { if (e.target === e.currentTarget && !moved.current) onClose() }

  const download = () => {
    if (onDownload) return onDownload()
    const a = document.createElement('a'); a.href = src; a.download = name || defaultName(); a.click()
  }
  const share = async () => {
    if (onShare) return onShare()
    try { if (navigator.share) { await navigator.share({ title: 'AIROOM', url: location.href }); return } } catch { /* отменили — не страшно */ }
    try { await navigator.clipboard?.writeText(location.href); setShared(true); setTimeout(() => setShared(false), 1600) } catch { /* ignore */ }
  }

  return (
    <motion.div className="fixed inset-0 z-[4500]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      {/* подложка */}
      <div className="absolute inset-0 bg-black/85 backdrop-blur-md" onClick={onClose} />

      {/* крестик — строго в правом верхнем углу, с hover-подсветкой */}
      <button onClick={onClose} aria-label="Закрыть просмотр" title="Закрыть (Esc)"
        className="absolute top-4 right-4 sm:top-5 sm:right-5 z-20 w-11 h-11 rounded-full bg-black/50 border border-white/15 backdrop-blur-md text-white/80 flex items-center justify-center transition-all hover:text-[#F5C800] hover:border-[#F5C800]/60 hover:shadow-[0_0_20px_rgba(245,200,0,0.55)] active:scale-90">
        <X size={20} strokeWidth={2.5} />
      </button>

      {/* область изображения — клик по пустому месту закрывает */}
      <div
        ref={boxRef}
        className="absolute inset-0 z-[1] flex items-center justify-center overflow-hidden touch-none select-none px-3"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPointer} onPointerCancel={endPointer}
        onDoubleClick={onDoubleClick} onClick={onBgClick}
        style={{ cursor: view.s > 1 ? (grabbing ? 'grabbing' : 'grab') : 'default' }}
      >
        <motion.img
          src={src} alt={alt} draggable={false}
          initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.25 }}
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
            transition: grabbing || pinch.current ? 'none' : 'transform 0.12s ease-out',
            maxWidth: '92vw', maxHeight: 'calc(100vh - 150px)', willChange: 'transform',
            cursor: view.s > 1 ? 'inherit' : 'zoom-in',
          }}
          className="object-contain rounded-xl shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      {/* целевые действия — по центру под фото */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3">
        <button onClick={download} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-semibold text-sm px-5 py-3 rounded-xl shadow-lg hover:bg-[#e0b400] active:scale-95 transition-all">
          <Download size={17} /> Скачать
        </button>
        <button onClick={share} className="flex items-center gap-2 bg-black/55 border border-white/15 backdrop-blur-md text-white/85 text-sm px-5 py-3 rounded-xl hover:border-white/35 hover:text-white active:scale-95 transition-all">
          <Share2 size={17} /> {shared ? 'Ссылка скопирована' : 'Поделиться'}
        </button>
      </div>
    </motion.div>
  )
}

export default function ImageZoom({ src, onClose, onDownload, onShare, name, alt = 'Просмотр изображения' }: {
  src: string | null; onClose: () => void; onDownload?: () => void; onShare?: () => void; name?: string; alt?: string
}) {
  if (typeof document === 'undefined') return null
  return createPortal(
    <AnimatePresence>{src && <Viewer key="zoom" src={src} onClose={onClose} onDownload={onDownload} onShare={onShare} name={name} alt={alt} />}</AnimatePresence>,
    document.body,
  )
}

/* Готовая кликабельная картинка: сама хранит состояние, по клику открывает модалку.
   Заменяет обычный <img> результата — отдельный state/рендер на странице не нужен.
   ВАЖНО: родитель должен быть position: relative (для подсказки «Открыть»). */
export function ZoomableImage({ src, alt = 'Просмотр изображения', className = 'w-full h-full object-cover', onDownload, onShare, name, hint = true }: {
  src: string; alt?: string; className?: string; onDownload?: () => void; onShare?: () => void; name?: string; hint?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Открыть в полном размере" className="group/zoom block w-full h-full cursor-zoom-in">
        <img src={src} alt={alt} className={className} draggable={false} />
        {hint && (
          <span className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-black/55 backdrop-blur-md text-white/85 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg opacity-0 group-hover/zoom:opacity-100 transition-opacity pointer-events-none">
            <Maximize2 size={13} /> Открыть
          </span>
        )}
      </button>
      <ImageZoom src={open ? src : null} onClose={() => setOpen(false)} onDownload={onDownload} onShare={onShare} name={name} alt={alt} />
    </>
  )
}
