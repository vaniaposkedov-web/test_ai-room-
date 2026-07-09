import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Loader2, Check, AlertTriangle, X, Images } from 'lucide-react'
import { useStudio } from '@/workspace/studioStore'

/* ── Плашка фоновой генерации ──
   Когда пользователь свернул генерацию и ушёл со страницы, процесс продолжается,
   а внизу висит компактное окно со статусом. По завершении — «готово, открыть».
   Живёт в AppLayout (один экземпляр, переживает переходы между разделами). */
export default function BgGenBar() {
  const navigate = useNavigate()
  const bgGen = useStudio((s) => s.bgGen)
  const bgDone = useStudio((s) => s.bgDone)
  const ackBgDone = useStudio((s) => s.ackBgDone)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!bgGen) return
    setElapsed(Math.floor((Date.now() - bgGen.startedAt) / 1000))
    const iv = window.setInterval(() => setElapsed(Math.floor((Date.now() - bgGen.startedAt) / 1000)), 1000)
    return () => window.clearInterval(iv)
  }, [bgGen])

  // «готово» само гаснет через 12 c, если пользователь не закрыл
  useEffect(() => {
    if (!bgDone) return
    const t = window.setTimeout(() => ackBgDone(), 12000)
    return () => window.clearTimeout(t)
  }, [bgDone, ackBgDone])

  const show = !!bgGen || !!bgDone
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1600] w-[min(92vw,420px)]">
          {bgGen ? (
            <div className="flex items-center gap-3 rounded-2xl border border-[#F5C800]/25 bg-[#242424]/95 backdrop-blur-md px-4 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.5)]">
              <Loader2 size={18} className="text-[#F5C800] animate-spin shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">Генерация в фоне · «{bgGen.toolName}»</div>
                <div className="text-[11.5px] text-white/45">Идёт {elapsed} с — можно продолжать работу, результат сохранится</div>
              </div>
            </div>
          ) : bgDone ? (
            <div className={`flex items-center gap-3 rounded-2xl border px-4 py-3 backdrop-blur-md shadow-[0_18px_50px_rgba(0,0,0,0.5)] ${bgDone.ok ? 'border-[#22C55E]/30 bg-[#1e2b22]/95' : 'border-[#EF4444]/30 bg-[#2b1e1e]/95'}`}>
              {bgDone.ok
                ? <span className="w-8 h-8 rounded-full bg-[#22C55E]/15 flex items-center justify-center shrink-0"><Check size={16} className="text-[#22C55E]" /></span>
                : <span className="w-8 h-8 rounded-full bg-[#EF4444]/15 flex items-center justify-center shrink-0"><AlertTriangle size={16} className="text-[#EF4444]" /></span>}
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">{bgDone.ok ? 'Генерация готова' : 'Не удалось сгенерировать'}</div>
                <div className="text-[11.5px] text-white/45 truncate">«{bgDone.toolName}»{bgDone.ok ? ' — результат в вашем профиле' : ' — попробуйте ещё раз'}</div>
              </div>
              {bgDone.ok && (
                <button onClick={() => { ackBgDone(); navigate('/app/profile') }} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold text-[12.5px] px-3 py-2 shrink-0 hover:bg-[#e0b400] transition-colors">
                  <Images size={14} /> Открыть
                </button>
              )}
              <button onClick={ackBgDone} className="w-7 h-7 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] shrink-0 transition-colors"><X size={15} /></button>
            </div>
          ) : null}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
