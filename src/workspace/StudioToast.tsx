import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'
import {
  Sparkles, Copy, ClipboardCopy, Download, Share2, Link2, ThumbsUp, ThumbsDown,
  RefreshCw, Cpu, Plus, Check, X, Wand2, Lightbulb, Trash2,
} from 'lucide-react'
import { useStudio } from '@/workspace/studioStore'

// строковый ключ из setToast({ icon }) → реальная иконка действия
const ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles, copy: Copy, 'clipboard-copy': ClipboardCopy, download: Download,
  'share-2': Share2, 'link-2': Link2, 'thumbs-up': ThumbsUp, 'thumbs-down': ThumbsDown,
  'refresh-cw': RefreshCw, cpu: Cpu, plus: Plus, check: Check, wand: Wand2,
  lightbulb: Lightbulb, trash: Trash2,
}

export default function StudioToast() {
  const toast = useStudio((s) => s.toast)
  const setToast = useStudio((s) => s.setToast)
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t) }, [toast, setToast])
  const Icon = (toast && toast.icon && ICONS[toast.icon]) || Sparkles
  return (
    <AnimatePresence>
      {toast && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[5000] flex items-center gap-2.5 rounded-xl border border-white/[0.1] bg-[#242424] px-4 py-3 shadow-2xl">
          <Icon size={15} className="text-[#F5C800]" />
          <span className="text-sm text-white/85">{toast.text}</span>
          <button onClick={() => setToast(null)} className="text-white/30 hover:text-white"><X size={13} /></button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
