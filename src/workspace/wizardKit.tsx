/* ─────────────────────────────────
   Общий набор компонентов для визардов категорий генерации.
   Единый стиль рабочей области: сетка-фон, акцент #F5C800, шаги, лоадер,
   оценка с опросом, действия результата. Используется во всех инструментах.
───────────────────────────────── */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Download, Share2, RefreshCw, ThumbsUp, ThumbsDown, Check, Home, Loader2, ChevronDown, ChevronLeft, Star, Image as ImageIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import type { Format } from '@/workspace/studioStore'
import type { Lang } from '@/lib/ai'
import { toolStages, toolTotalCost } from '@/workspace/tools'
import GenLoader from '@/workspace/GenLoader'
import GenVisual, { playPhases, type GenVisualState, type PhaseTimeline } from '@/workspace/GenVisual'
import FeedbackModal, { type Feedback } from '@/workspace/FeedbackModal'
import { shouldAskFeedback } from '@/workspace/feedbackGate'

export const ACCENT = '#F5C800'
export const GRID_BG = {
  backgroundColor: '#1c1c1c',
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)',
  backgroundSize: '60px 60px',
}
export const FORMATS: Format[] = ['9:16', '3:4', '1:1', '4:5', '4:3', '16:9']
export const RATIO_CSS: Record<Format, string> = { '9:16': '9/16', '3:4': '3/4', '1:1': '1/1', '4:5': '4/5', '4:3': '4/3', '16:9': '16/9' }
export const RES = [{ id: '1k', label: '1К' }, { id: '2k', label: '2К' }, { id: '4k', label: '4К' }] as const
export type Res = (typeof RES)[number]['id']

/* Кнопки количества вариантов в пределах потолка модели (потолок задаётся выбором модели в админке). */
export const variantCounts = (max: number, min = 1): number[] => {
  const opts = [1, 2, 3, 4, 5, 6, 8, 10, 12].filter((n) => n >= min && n <= max)
  return opts.length ? opts : [Math.max(min, 1)]
}

export const fileToDataUrl = (file: File, cb: (url: string) => void) => { const r = new FileReader(); r.onload = () => cb(r.result as string); r.readAsDataURL(file) }

/* ── Удобная вставка фото в любое поле: перетаскивание (drag&drop) + Ctrl/⌘+V ──
   useImageDrop(onFile, filled) возвращает { dropProps, isOver }:
   • dropProps — навесить на дропзону (drag&drop + отметка наведения для вставки);
   • isOver — true, когда над полем тащат файл (для подсветки рамки).
   Вставка из буфера — один глобальный слушатель paste: картинка идёт в НАВЕДЁННОЕ курсором поле,
   иначе в первое ПУСТОЕ, иначе в первое зарегистрированное. Ввод в текстовые поля не перехватываем. */
type DropEntry = { filled: boolean; onFile: (f: File) => void; hovered: boolean }
const dropRegistry: DropEntry[] = []
let pasteBound = false
const firstImage = (files?: FileList | null): File | null =>
  files ? Array.from(files).find((f) => f.type.startsWith('image/')) ?? null : null
function bindGlobalPaste() {
  if (pasteBound || typeof document === 'undefined') return
  pasteBound = true
  document.addEventListener('paste', (e: ClipboardEvent) => {
    if (!dropRegistry.length) return
    const el = document.activeElement as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return // не мешаем набору текста
    const items = e.clipboardData?.items
    let file: File | null = null
    for (const it of items ? Array.from(items) : []) if (it.kind === 'file' && it.type.startsWith('image/')) { file = it.getAsFile(); if (file) break }
    if (!file) return
    const target = dropRegistry.find((r) => r.hovered) || dropRegistry.find((r) => !r.filled) || dropRegistry[0]
    if (target) { e.preventDefault(); target.onFile(file) }
  })
}
export function useImageDrop(onFile: (file: File) => void, filled = false) {
  const [isOver, setIsOver] = useState(false)
  const entry = useRef<DropEntry>({ filled, onFile, hovered: false })
  entry.current.filled = filled; entry.current.onFile = onFile // держим актуальными
  useEffect(() => {
    bindGlobalPaste()
    const e = entry.current
    dropRegistry.push(e)
    return () => { const i = dropRegistry.indexOf(e); if (i >= 0) dropRegistry.splice(i, 1) }
  }, [])
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => { e.preventDefault(); setIsOver(true) },
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setIsOver(true) },
    onDragLeave: (e: React.DragEvent) => { e.preventDefault(); setIsOver(false) },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setIsOver(false); const f = firstImage(e.dataTransfer.files); if (f) onFile(f) },
    onMouseEnter: () => { entry.current.hovered = true },
    onMouseLeave: () => { entry.current.hovered = false },
  }
  return { dropProps, isOver }
}
export const downloadUrl = (url: string, name: string) => { const a = document.createElement('a'); a.href = url; a.download = name; a.click() }

/* Апскейл изображения под выбранное качество для СКАЧИВАНИЯ (нативно провайдер больше ~1.4K
   не отдаёт). БЕЗ кропа и полей: соотношение сторон исходника сохраняется, длинная сторона
   растягивается до целевой. Никогда не уменьшает (если исходник уже крупнее — отдаём как есть). */
export const RES_PX: Record<Res, number> = { '1k': 1024, '2k': 2048, '4k': 3840 }
export async function upscaleToRes(dataUrl: string, res: Res): Promise<string> {
  const target = RES_PX[res] ?? 2048
  const img = new Image()
  await new Promise<void>((ok, err) => { img.onload = () => ok(); img.onerror = () => err(new Error('img')); img.src = dataUrl })
  const long = Math.max(img.width, img.height)
  if (!long || long >= target) return dataUrl // не уменьшаем — качество не режем
  const k = target / long
  const W = Math.round(img.width * k), H = Math.round(img.height * k)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')!; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, W, H)
  return cv.toDataURL('image/png')
}
/* скачать изображение с апскейлом под качество; при сбое — оригинал без изменений */
export async function downloadImageAtRes(url: string, res: Res, name: string): Promise<void> {
  let out = url
  try { out = await upscaleToRes(url, res) } catch { /* отдаём как есть */ }
  downloadUrl(out, name)
}

/* фоновые свечения */
export function Glow() {
  return (
    <>
      <motion.div animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.8, 0.5] }} transition={{ duration: 9, repeat: Infinity }} className="pointer-events-none absolute -top-24 left-[15%] w-[600px] h-[600px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.07), transparent 70%)' }} />
      <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.4, 0.7, 0.4] }} transition={{ duration: 11, repeat: Infinity, delay: 1 }} className="pointer-events-none absolute bottom-0 right-[5%] w-[480px] h-[480px] rounded-full blur-[110px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.05), transparent 70%)' }} />
    </>
  )
}

export function Badge({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <span className="inline-flex items-center gap-2 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/[0.06] px-3.5 py-1.5 text-[11px] tracking-wider text-[#F5C800]"><Icon size={13} /> {children}</span>
}

/* индикатор шагов (адаптивный, любое число шагов) */
export function Steps({ step, defs }: { step: number; defs: { n: number; label: string; icon: LucideIcon }[] }) {
  const cur = Math.floor(step)
  const inset = 100 / defs.length / 2
  return (
    <div className="relative mx-auto max-w-sm px-2">
      <div className="absolute top-5 sm:top-6 h-[3px] rounded bg-white/[0.08]" style={{ left: `${inset}%`, right: `${inset}%` }} />
      <motion.div className="absolute top-5 sm:top-6 h-[3px] rounded" style={{ background: ACCENT, left: `${inset}%` }}
        initial={false} animate={{ width: `calc((100% - ${inset * 2}%) * ${(cur - 1) / Math.max(defs.length - 1, 1)})` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
      <div className="relative flex items-start">
        {defs.map((sd) => {
          const done = sd.n < cur, active = sd.n === cur, Icon = sd.icon
          return (
            <div key={sd.n} className="flex-1 flex flex-col items-center gap-2">
              <motion.div animate={{ background: active || done ? ACCENT : '#242424', scale: active ? 1.1 : 1, boxShadow: active ? '0 0 0 5px rgba(245,200,0,0.12), 0 8px 22px rgba(245,200,0,0.22)' : '0 0 0 0 transparent' }}
                transition={{ duration: 0.35 }} className="w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center border"
                style={{ borderColor: active || done ? ACCENT : 'rgba(255,255,255,0.08)', color: active || done ? '#111' : 'rgba(255,255,255,0.5)' }}>
                <AnimatePresence mode="wait"><motion.span key={done ? 'c' : 'i'} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.2 }}>{done ? <Check size={16} strokeWidth={3} /> : <Icon size={16} />}</motion.span></AnimatePresence>
              </motion.div>
              <span className={`text-[11px] sm:text-[12px] font-semibold text-center ${active ? 'text-white' : 'text-white/40'}`}>{sd.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* пропорции мини-превью формата внутри квадрата S×S */
function ratioBox(r: Format, S = 30) {
  const [a, b] = r.split(':').map(Number)
  return a >= b ? { w: S, h: Math.max(7, Math.round((S * b) / a)) } : { w: Math.max(7, Math.round((S * a) / b)), h: S }
}

const FMT_META: Record<Format, { label: string; use: string }> = {
  '9:16': { label: 'Сторис', use: 'Reels · Stories' },
  '3:4': { label: 'Книжное', use: 'Карточка' },
  '1:1': { label: 'Квадрат', use: 'Аватар · лента' },
  '4:5': { label: 'Портрет', use: 'Лента WB / Ozon' },
  '4:3': { label: 'Альбом', use: 'Слайд · баннер' },
  '16:9': { label: 'Широкое', use: 'Обложка' },
}

/* Выбор формата кадра: наглядные пропорциональные карточки-кадры (формы сравнимы
   на одной «сцене»). Мобайл — горизонтальный скролл со снапом, десктоп — перенос в ряд. */
export function FormatPicker({ value, onChange, formats = FORMATS }: { value: Format; onChange: (f: Format) => void; formats?: Format[] }) {
  return (
    /* ПК: все форматы в один ряд (сжимаются по ширине блока, не переносятся). Мобайл — без изменений (перенос/центр). */
    <div className="flex flex-wrap justify-center gap-2.5 sm:flex-nowrap sm:gap-2">
      {formats.map((f) => {
        const on = value === f
        const d = ratioBox(f, 60) // кадр вписан в сцену 60×60 → пропорции сравнимы между форматами
        const m = FMT_META[f]
        return (
          <motion.button key={f} type="button" onClick={() => onChange(f)} whileTap={{ scale: 0.96 }}
            className="relative w-[120px] sm:w-auto sm:flex-1 sm:min-w-0 sm:max-w-[140px] rounded-2xl border p-3 sm:p-2.5 flex flex-col items-center gap-2 sm:gap-1.5 transition-colors"
            style={{ borderColor: on ? ACCENT : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.07)' : '#242424' }}>
            <AnimatePresence>
              {on && (
                <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
                  className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center z-10" style={{ background: ACCENT, color: '#111' }}>
                  <Check size={12} strokeWidth={3} />
                </motion.span>
              )}
            </AnimatePresence>
            {/* ПК: название над форматом */}
            <span className="hidden sm:block text-[10px] leading-none" style={{ color: on ? ACCENT : 'rgba(255,255,255,0.6)' }}>{m.label}</span>
            <span className="flex items-center justify-center" style={{ height: 60 }}>
              <motion.span layout transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                className="rounded-md border flex items-center justify-center overflow-hidden"
                style={{ width: d.w, height: d.h, borderColor: on ? ACCENT : 'rgba(255,255,255,0.28)', background: on ? 'linear-gradient(135deg, rgba(245,200,0,0.22), rgba(245,200,0,0.04))' : 'linear-gradient(135deg,#343434,#262626)' }}>
                <ImageIcon size={14} style={{ color: on ? ACCENT : 'rgba(255,255,255,0.3)' }} />
              </motion.span>
            </span>
            <span className="flex flex-col items-center leading-tight text-center">
              <span className="font-['Unbounded'] font-bold text-[12px]" style={{ color: on ? ACCENT : 'rgba(255,255,255,0.88)' }}>{f}</span>
              {/* мобайл: название и назначение под форматом (как было) */}
              <span className="sm:hidden text-[10.5px] text-white/60 mt-0.5">{m.label}</span>
              <span className="sm:hidden text-[9.5px] text-white/35 mt-px">{m.use}</span>
            </span>
          </motion.button>
        )
      })}
    </div>
  )
}

const RES_META: Record<Res, { name: string; use: string; level: number }> = {
  '1k': { name: 'Базовое', use: 'Быстрее всего', level: 1 },
  '2k': { name: 'Оптимум', use: 'Рекомендуется', level: 2 },
  '4k': { name: 'Максимум', use: 'Премиум-чёткость', level: 3 },
}

/* Выбор качества — карточки в стиле формата (визуальный «уровень» + подпись). */
export function QualityPicker({ value, onChange }: { value: Res; onChange: (r: Res) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-2.5">
      {RES.map((r) => {
        const on = value === r.id
        const m = RES_META[r.id]
        return (
          <motion.button key={r.id} type="button" onClick={() => onChange(r.id)} whileTap={{ scale: 0.96 }}
            className="relative w-[120px] rounded-2xl border p-3 flex flex-col items-center gap-2 transition-colors"
            style={{ borderColor: on ? ACCENT : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.07)' : '#242424' }}>
            <AnimatePresence>{on && <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center z-10" style={{ background: ACCENT, color: '#111' }}><Check size={12} strokeWidth={3} /></motion.span>}</AnimatePresence>
            <span className="flex items-end gap-1.5" style={{ height: 60 }}>
              {[0, 1, 2].map((i) => <span key={i} className="w-2.5 rounded-sm transition-colors" style={{ height: 16 + i * 15, background: i < m.level ? (on ? ACCENT : 'rgba(255,255,255,0.45)') : 'rgba(255,255,255,0.12)' }} />)}
            </span>
            <span className="flex flex-col items-center leading-tight text-center">
              <span className="font-['Unbounded'] font-bold text-[14px]" style={{ color: on ? ACCENT : 'rgba(255,255,255,0.88)' }}>{r.label}</span>
              <span className="text-[10.5px] text-white/60 mt-0.5">{m.name}</span>
              <span className="text-[9.5px] text-white/35 mt-px">{m.use}</span>
            </span>
          </motion.button>
        )
      })}
    </div>
  )
}

/* Выбор количества — карточки в едином стиле (центр + растяжение под ширину). */
export function CountPicker({ value, onChange, counts, recommended }: { value: number; onChange: (n: number) => void; counts: number[]; recommended?: number }) {
  return (
    <div className="flex flex-wrap justify-center gap-2.5 sm:flex-nowrap">
      {counts.map((n) => {
        const on = value === n
        return (
          <motion.button key={n} type="button" onClick={() => onChange(n)} whileTap={{ scale: 0.96 }}
            className="relative w-[80px] sm:w-auto sm:flex-1 sm:min-w-0 sm:max-w-[100px] rounded-2xl border py-3.5 flex flex-col items-center justify-center gap-1 transition-colors"
            style={{ borderColor: on ? ACCENT : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.07)' : '#242424' }}>
            <AnimatePresence>{on && <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center z-10" style={{ background: ACCENT, color: '#111' }}><Check size={11} strokeWidth={3} /></motion.span>}</AnimatePresence>
            <span className="font-['Unbounded'] font-black text-[24px] leading-none" style={{ color: on ? ACCENT : 'rgba(255,255,255,0.9)' }}>{n}</span>
            <span className="text-[9px] font-semibold" style={{ color: recommended === n ? ACCENT : 'rgba(255,255,255,0.35)' }}>{recommended === n ? 'реком.' : 'шт.'}</span>
          </motion.button>
        )
      })}
    </div>
  )
}

/* Выбор языка генерируемого контента — карточки: флаг + название языка + русская подпись. */
const LANGS: { id: Lang; code: string; name: string; flag: string }[] = [
  { id: 'ru', code: 'Русский', name: 'русский', flag: '🇷🇺' },
  { id: 'en', code: 'English', name: 'английский', flag: '🇬🇧' },
  { id: 'zh', code: '中文', name: 'китайский', flag: '🇨🇳' },
  { id: 'fr', code: 'Français', name: 'французский', flag: '🇫🇷' },
]
export function LangPicker({ value, onChange }: { value: Lang; onChange: (l: Lang) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5 max-w-[520px] mx-auto">
      {LANGS.map((l) => {
        const on = value === l.id
        return (
          <motion.button key={l.id} type="button" onClick={() => onChange(l.id)} whileTap={{ scale: 0.96 }}
            className="relative w-full min-w-0 rounded-xl sm:rounded-2xl border p-2 sm:p-3 flex flex-col items-center gap-1 sm:gap-2 transition-colors"
            style={{ borderColor: on ? ACCENT : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.07)' : '#242424' }}>
            <AnimatePresence>{on && <motion.span initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} className="absolute top-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center z-10" style={{ background: ACCENT, color: '#111' }}><Check size={11} strokeWidth={3} /></motion.span>}</AnimatePresence>
            <span className="flex items-center justify-center h-8 sm:h-11 text-[22px] sm:text-[28px] leading-none">{l.flag}</span>
            <span className="flex flex-col items-center leading-tight text-center w-full min-w-0">
              <span className="font-['Unbounded'] font-bold text-[10px] sm:text-[12.5px] truncate max-w-full" style={{ color: on ? ACCENT : 'rgba(255,255,255,0.88)' }}>{l.code}</span>
              <span className="text-[9px] sm:text-[10.5px] text-white/55 mt-0.5 truncate max-w-full">{l.name}</span>
            </span>
          </motion.button>
        )
      })}
    </div>
  )
}

/* Единая кнопка «Сбросить» под загруженным фото (стиль из Инфографики) — одинаковая во всех инструментах. */
export function ResetButton({ onClick, label = 'Сбросить' }: { onClick: () => void; label?: string }) {
  return <button type="button" onClick={onClick} className="mt-2 w-full text-xs text-white/45 hover:text-white py-1.5 rounded-lg border border-white/10 transition-colors">{label}</button>
}

export function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  return <div className="mt-7"><span className="block text-[12px] uppercase tracking-wider text-white/55 mb-3">{label}</span>{children}</div>
}

/* первичная кнопка генерации */
export function GenerateButton({ onClick, disabled, icon: Icon, children, dataGuide }: { onClick: () => void; disabled?: boolean; icon: LucideIcon; children: ReactNode; dataGuide?: string }) {
  return (
    <motion.button data-guide={dataGuide} whileHover={{ scale: disabled ? 1 : 1.03 }} whileTap={{ scale: 0.97 }} disabled={disabled} onClick={onClick}
      className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-7 py-3.5 rounded-xl disabled:opacity-30 disabled:cursor-not-allowed">
      {children} <Icon size={16} />
    </motion.button>
  )
}

/* разбивка стоимости по этапам — прозрачно показывает, за что списываются звёзды */
export function CostBreakdown({ toolId, count = 1 }: { toolId: string; count?: number }) {
  const [open, setOpen] = useState(false)
  const stages = toolStages(toolId)
  const total = toolTotalCost(toolId) * count
  return (
    <div className="mt-7 rounded-xl border border-[#F5C800]/15 bg-[#F5C800]/[0.04] overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between px-4 py-3 text-left">
        <span className="flex items-center gap-2 text-[13px] text-white/70"><Star size={14} className="text-[#F5C800]" fill="currentColor" /> Стоимость по этапам{count > 1 ? ` · ${count} вар.` : ''}</span>
        <span className="flex items-center gap-2"><span className="font-['Unbounded'] font-bold text-[#F5C800] text-[15px]">{total} ★</span><ChevronDown size={16} className={`text-white/35 transition-transform ${open ? 'rotate-180' : ''}`} /></span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }}>
            <div className="px-4 pb-3.5">
              <div className="border-t border-white/[0.06] pt-2.5 space-y-1.5">
                {stages.map((st, i) => (
                  <div key={st.id} className="flex items-center justify-between text-[12.5px]">
                    <span className="flex items-center gap-2 text-white/55"><span className="w-5 h-5 rounded-md bg-[#F5C800]/10 text-[#F5C800] text-[10px] flex items-center justify-center font-bold shrink-0">{i + 1}</span>{st.label}</span>
                    <span className="shrink-0 tabular-nums" style={{ color: st.cost === 0 ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.7)' }}>{st.cost === 0 ? 'бесплатно' : `${st.cost} ★${count > 1 ? ` × ${count}` : ''}`}</span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-white/30 mt-2.5">Списывается по этапам · бесплатные шаги не тарифицируются</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* полноэкранный лоадер генерации */
/* прогресс по времени: к ~90% подходим около eta (ожидаемая длительность, сек), затем медленно
   крадёмся к 99% и не «застреваем»; при завершении генерации внешне выставляется 100%. */
export const etaProgress = (elapsedSec: number, eta: number) => Math.min(99, (1 - Math.exp(-elapsedSec / (Math.max(2, eta) * 0.45))) * 99)

export function GenOverlay({ loading, title, msg, progress, visual, onBack }: { loading: boolean; title: string; msg: string; progress: number; visual?: GenVisualState | null; onBack?: () => void }) {
  return (
    <AnimatePresence>
      {loading && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[2000] bg-[#1c1c1c] flex flex-col items-center justify-center gap-6 px-8" style={GRID_BG}>
          {onBack && (
            <button onClick={onBack} className="absolute top-5 left-5 flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] text-white/70 hover:text-white hover:border-white/25 px-3.5 py-2 text-[13px] transition-colors">
              <ChevronLeft size={16} /> Свернуть в фон
            </button>
          )}
          {visual ? <GenVisual {...visual} /> : <GenLoader />}
          <h3 className="font-['Unbounded'] font-bold text-xl sm:text-2xl text-center">{title}</h3>
          <div className="w-72 max-w-full">
            <div className="flex items-end justify-between mb-2 gap-3">
              <AnimatePresence mode="wait"><motion.span key={msg} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="text-white/50 text-[13px]">{msg}</motion.span></AnimatePresence>
              <span className="text-[#F5C800] font-['Unbounded'] font-bold text-lg leading-none tabular-nums shrink-0">{Math.round(progress)}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><motion.div className="h-full bg-[#F5C800]" animate={{ width: `${progress}%` }} transition={{ ease: 'easeOut' }} /></div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/* хук лоадера: прогресс по времени (eta — ожидаемая длительность) + ротация сообщений */
export function useLoader(msgs: string[]) {
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [msg, setMsg] = useState(msgs[0])
  const [title, setTitle] = useState('Генерируем…')
  /* визуализация работы: фазы идут авто-таймлайном (analyze→palette→prompt→compose→render) */
  const [visual, setVisual] = useState<GenVisualState | null>(null)
  const refs = useRef<{ p?: number; m?: number; tl?: PhaseTimeline | null }>({})
  /* v.phase === 'render' → простой статичный кадр (напр. «Белый фон»);
     v.phase === 'analyze' → запускаем полный таймлайн фаз (render можно задать через v.renderImage). */
  const start = (t = 'Генерируем…', eta = 20, v: GenVisualState | null = null) => {
    setTitle(t); setLoading(true); setProgress(0); setMsg(msgs[0])
    refs.current.tl?.stop(); refs.current.tl = null
    if (v && v.phase === 'analyze') refs.current.tl = playPhases(setVisual, { inspect: v.image, render: v.renderImage, eta })
    else setVisual(v)
    const t0 = performance.now()
    refs.current.p = window.setInterval(() => setProgress(etaProgress((performance.now() - t0) / 1000, eta)), 150)
    let i = 0; refs.current.m = window.setInterval(() => { i = Math.min(i + 1, msgs.length - 1); setMsg(msgs[i]) }, Math.max(1100, (eta * 1000) / Math.max(msgs.length, 1)))
  }
  /* подставить реальный текст промта, когда он вернулся с анализа (фаза «prompt» подхватит) */
  const setPrompt = (text: string) => refs.current.tl?.setPrompt(text)
  const stop = () => { if (refs.current.p) clearInterval(refs.current.p); if (refs.current.m) clearInterval(refs.current.m); refs.current.tl?.stop(); setProgress(100); setTimeout(() => setLoading(false), 350) }
  useEffect(() => () => { if (refs.current.p) clearInterval(refs.current.p); if (refs.current.m) clearInterval(refs.current.m); refs.current.tl?.stop() }, [])
  return { loading, progress, msg, title, start, stop, visual, setVisual, setPrompt }
}

/* хук оценки результата: лайк / опрос «Не нравится» с гейтом + перегенерация */
export function useFeedbackFlow(onRegen: (fb?: Feedback) => void, onLike?: () => void) {
  const [rate, setRate] = useState<'up' | 'down' | null>(null)
  const [open, setOpen] = useState(false)
  const like = () => { setRate('up'); onLike?.() }
  const dislike = () => { setRate('down'); if (shouldAskFeedback()) setOpen(true); else onRegen() }
  const submit = (fb: Feedback) => { setOpen(false); setRate('down'); onRegen(fb) }
  return { rate, open, like, dislike, submit, close: () => setOpen(false) }
}

/* строка оценки */
export function RateRow({ rate, onLike, onDislike, label = 'Как вам результат?' }: { rate: 'up' | 'down' | null; onLike: () => void; onDislike: () => void; label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 mt-6">
      <span className="text-sm text-white/55">{label}</span>
      <div className="flex gap-3">
        <button onClick={onLike} className="flex items-center gap-2 rounded-xl border px-6 py-3 text-sm font-semibold transition-colors" style={{ borderColor: rate === 'up' ? ACCENT : 'rgba(245,200,0,0.3)', color: ACCENT, background: rate === 'up' ? 'rgba(245,200,0,0.22)' : 'rgba(245,200,0,0.1)' }}><ThumbsUp size={15} className={rate === 'up' ? 'fill-[#F5C800]' : ''} /> Нравится</button>
        <button onClick={onDislike} className="flex items-center gap-2 rounded-xl border px-6 py-3 text-sm transition-colors" style={{ borderColor: rate === 'down' ? ACCENT : 'rgba(255,255,255,0.1)', color: rate === 'down' ? ACCENT : 'rgba(255,255,255,0.7)' }}><ThumbsDown size={15} /> Не нравится</button>
      </div>
    </div>
  )
}

/* действия результата */
export function ResultActions({ onDownload, onShare, onRetry, downloadLabel = 'Скачать', retryLabel = 'Создать ещё' }: { onDownload?: () => void; onShare: () => void; onRetry: () => void; downloadLabel?: string; retryLabel?: string }) {
  const navigate = useNavigate()
  return (
    <>
      <div className="grid sm:grid-cols-2 gap-3 mt-6">
        {onDownload && <button onClick={onDownload} className="flex items-center justify-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-[13px] py-3.5 rounded-xl hover:bg-[#e0b400] transition-colors"><Download size={16} /> {downloadLabel}</button>}
        <button onClick={onShare} className="flex items-center justify-center gap-2 border border-white/10 text-white/80 text-sm py-3.5 rounded-xl hover:border-white/20"><Share2 size={16} /> Поделиться</button>
      </div>
      <div className="flex flex-wrap gap-3 justify-center mt-5">
        <button onClick={onRetry} className="flex items-center gap-2 rounded-xl border border-[#F5C800]/30 px-7 py-3 text-sm font-semibold text-[#F5C800] hover:bg-[#F5C800]/[0.06] transition-colors"><RefreshCw size={15} /> {retryLabel}</button>
        <button onClick={() => navigate('/app')} className="flex items-center gap-2 rounded-xl border border-white/10 px-7 py-3 text-sm text-white/70 hover:border-white/20 hover:text-white transition-colors"><Home size={15} /> К инструментам</button>
      </div>
    </>
  )
}

export { FeedbackModal, Loader2 }
export type { Feedback }
