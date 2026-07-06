/* ─────────────────────────────────
   Модалка «Поддержка».
   Логика: пользователь описывает вопрос и оставляет СВОЙ контакт + соцсеть для связи.
   Заявка уходит в админку («Заявки», plan = «Поддержка») вместе с данными аккаунта —
   админ находит обращение и сам пишет пользователю по указанному контакту.
───────────────────────────────── */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, User, AtSign, MessageSquare, CheckCircle, Loader2, LifeBuoy } from 'lucide-react'
import { sendSupport, authErrorMessage, useAuth } from '@/lib/auth'

const NETWORKS = ['Telegram', 'WhatsApp', 'VK', 'Instagram', 'Телефон', 'Email'] as const
const placeholderFor = (n: string) => (n === 'Телефон' ? '+7 (___) ___-__-__' : n === 'Email' ? 'you@mail.ru' : n === 'Telegram' ? '@username или ссылка' : 'ник / номер / ссылка')

export default function SupportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useAuth((s) => s.user)
  const [name, setName] = useState('')
  const [network, setNetwork] = useState<string>('Telegram')
  const [contact, setContact] = useState('')
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])

  // подставляем имя из аккаунта при открытии
  useEffect(() => { if (open) setName((n) => n || user?.name || '') }, [open, user])
  // сброс формы при закрытии
  useEffect(() => { if (!open) setTimeout(() => { setDone(false); setError(''); setContact(''); setQuestion(''); setNetwork('Telegram') }, 250) }, [open])

  const submit = async () => {
    setError('')
    if (contact.trim().length < 3) { setError('Укажите ваш контакт для связи'); return }
    setLoading(true)
    try {
      // заявка привязывается к аккаунту на сервере (user_id) — админ видит, кто обратился
      await sendSupport({ name: name.trim() || undefined, network, contact: contact.trim(), message: question.trim() })
      setDone(true)
    } catch (e) { setError(authErrorMessage(e, 'Не удалось отправить — попробуйте позже')) }
    finally { setLoading(false) }
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[4000] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-white/[0.08] bg-[#1A1A1A] p-6 sm:p-7 shadow-2xl text-white font-['Onest']"
          >
            <button onClick={onClose} aria-label="Закрыть" className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={17} /></button>

            {done ? (
              <div className="py-6 flex flex-col items-center text-center">
                <motion.div initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 14 }} className="w-16 h-16 rounded-full bg-[#F5C800] flex items-center justify-center mb-5">
                  <CheckCircle size={30} className="text-[#111]" strokeWidth={2.5} />
                </motion.div>
                <h3 className="font-['Unbounded'] font-bold text-2xl mb-2">Заявка принята!</h3>
                <p className="text-white/45 text-sm max-w-[300px] leading-relaxed">Специалист поддержки свяжется с вами по указанному контакту — обычно в течение рабочего дня. Спасибо!</p>
                <button onClick={onClose} className="mt-6 font-['Unbounded'] font-bold text-sm px-6 py-3 rounded-xl bg-[#F5C800] text-[#111]">Готово</button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2.5 mb-1">
                  <span className="w-9 h-9 rounded-xl bg-[#F5C800]/15 border border-[#F5C800]/30 flex items-center justify-center"><LifeBuoy size={18} className="text-[#F5C800]" /></span>
                  <h3 className="font-['Unbounded'] font-bold text-xl">Поддержка</h3>
                </div>
                <p className="text-white/45 text-sm mb-5">Опишите вопрос и оставьте контакт — специалист свяжется с вами сам по удобной сети.</p>

                <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Как к вам обращаться</label>
                <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 mb-4">
                  <User size={15} className="text-white/30 shrink-0" />
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/20" />
                </div>

                <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Соцсеть для связи</label>
                <div className="flex flex-wrap gap-2 mb-4">
                  {NETWORKS.map((n) => (
                    <button key={n} type="button" onClick={() => setNetwork(n)} className="px-3.5 py-2 rounded-lg border text-[13px] font-semibold transition-colors"
                      style={{ borderColor: network === n ? '#F5C800' : 'rgba(255,255,255,0.1)', color: network === n ? '#F5C800' : 'rgba(255,255,255,0.65)', background: network === n ? 'rgba(245,200,0,0.08)' : 'transparent' }}>
                      {n}
                    </button>
                  ))}
                </div>

                <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Ваш контакт в «{network}»</label>
                <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3 mb-4">
                  <AtSign size={15} className="text-white/30 shrink-0" />
                  <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder={placeholderFor(network)} className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/20" />
                </div>

                <label className="block text-[11px] uppercase tracking-wider text-white/40 mb-1.5">Опишите вопрос <span className="lowercase tracking-normal text-white/25">(необязательно)</span></label>
                <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
                  <MessageSquare size={15} className="text-white/30 shrink-0 mt-1" />
                  <textarea value={question} onChange={(e) => setQuestion(e.target.value.slice(0, 1000))} rows={3} placeholder="Что случилось или в чём нужна помощь…" className="flex-1 bg-transparent text-[14px] outline-none resize-none placeholder:text-white/20" />
                </div>

                {error && <div className="mt-3 text-[12.5px] text-[#EF4444]">{error}</div>}

                <button onClick={submit} disabled={loading} className="mt-5 w-full py-3.5 rounded-xl bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold flex items-center justify-center gap-2 disabled:opacity-40">
                  {loading ? <Loader2 size={17} className="animate-spin" /> : 'Отправить заявку'}
                </button>
                <p className="text-center text-[11px] text-white/30 mt-3">Мы не пишем первыми в мессенджеры без вашей заявки. Данные используем только для ответа на обращение.</p>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
