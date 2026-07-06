import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'
import { X, RefreshCw, Check, Focus, Package, Move3d, Sun, Palette, LayoutTemplate, MessageSquareHeart } from 'lucide-react'

export interface Feedback { aspects: string[]; comment: string }

const ASPECTS: { label: string; icon: LucideIcon }[] = [
  { label: 'Качество и детализация', icon: Focus },
  { label: 'Похожесть на товар', icon: Package },
  { label: 'Поза и ракурс', icon: Move3d },
  { label: 'Фон и освещение', icon: Sun },
  { label: 'Цвета', icon: Palette },
  { label: 'Композиция', icon: LayoutTemplate },
]

/**
 * Опрос при оценке «Не нравится»: пользователь отмечает, что улучшить,
 * и может оставить комментарий. Пожелания учитываются при повторной генерации.
 */
export default function FeedbackModal({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (fb: Feedback) => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [comment, setComment] = useState('')
  const toggle = (a: string) => setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))
  const reset = () => { setPicked([]); setComment('') }
  const submit = (withDetails: boolean) => { onSubmit(withDetails ? { aspects: picked, comment: comment.trim() } : { aspects: [], comment: '' }); reset() }
  const close = () => { reset(); onClose() }

  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}
          className="fixed inset-0 z-[4000] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-6">
          <motion.div
            initial={{ y: 48, opacity: 0, scale: 0.97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 48, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 340, damping: 32 }} onClick={(e) => e.stopPropagation()}
            className="relative w-full sm:max-w-lg overflow-hidden rounded-t-3xl sm:rounded-3xl border border-white/[0.1] bg-[#202020] shadow-[0_20px_70px_rgba(0,0,0,0.6)]">
            {/* акцентное свечение сверху */}
            <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-72 h-48 rounded-full blur-[80px]" style={{ background: 'radial-gradient(circle, rgba(245,200,0,0.18), transparent 70%)' }} />
            {/* маркер свайпа на мобильном */}
            <div className="sm:hidden absolute top-2.5 left-1/2 -translate-x-1/2 w-10 h-1 rounded-full bg-white/15" />

            <div className="relative p-6 sm:p-7">
              <button onClick={close} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/50 hover:text-white flex items-center justify-center transition-colors"><X size={16} /></button>

              <div className="flex flex-col items-center text-center mb-6">
                <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.05, type: 'spring', stiffness: 260 }}
                  className="w-14 h-14 rounded-2xl bg-[#F5C800]/12 border border-[#F5C800]/30 flex items-center justify-center mb-4">
                  <MessageSquareHeart size={26} className="text-[#F5C800]" />
                </motion.div>
                <h3 className="font-['Unbounded'] font-bold text-xl">Помогите сделать лучше</h3>
                <p className="text-[13px] text-white/50 leading-relaxed mt-2 max-w-xs">Что улучшить в этом варианте? Нейросеть учтёт пожелания и сгенерирует заново</p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {ASPECTS.map(({ label, icon: Icon }, i) => {
                  const on = picked.includes(label)
                  return (
                    <motion.button key={label} onClick={() => toggle(label)}
                      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * i }}
                      className="relative flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition-colors"
                      style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#262626' }}>
                      <span className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: on ? 'rgba(245,200,0,0.16)' : 'rgba(255,255,255,0.05)' }}>
                        <Icon size={16} className={on ? 'text-[#F5C800]' : 'text-white/55'} />
                      </span>
                      <span className={`text-[12.5px] leading-tight ${on ? 'text-white' : 'text-white/65'}`}>{label}</span>
                      <AnimatePresence>
                        {on && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center"><Check size={12} strokeWidth={3} /></motion.span>}
                      </AnimatePresence>
                    </motion.button>
                  )
                })}
              </div>

              <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Свой комментарий (необязательно)…"
                className="mt-4 w-full bg-[#262626] border border-white/10 rounded-2xl px-4 py-3 text-sm outline-none focus:border-[#F5C800]/50 resize-none placeholder:text-white/25" />

              <div className="flex gap-3 mt-5">
                <button onClick={() => submit(false)} className="flex-1 rounded-2xl border border-white/10 text-white/65 text-sm py-3.5 hover:border-white/20 hover:text-white transition-colors">Просто переделать</button>
                <button onClick={() => submit(true)} disabled={!picked.length && !comment.trim()}
                  className="flex-[1.3] flex items-center justify-center gap-2 rounded-2xl bg-[#F5C800] text-[#111] font-semibold text-sm py-3.5 hover:bg-[#e0b400] disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                  <RefreshCw size={15} /> Переделать с учётом
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
