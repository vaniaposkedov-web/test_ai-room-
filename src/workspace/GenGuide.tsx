import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronRight, ChevronLeft, X, Sparkles, MousePointerClick } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { serverConfig } from '@/lib/config'
import { DEFAULT_GIT, type GitCfg } from '@/workspace/settings'

/* ── Гит — гид-помощник инструментов ──
   Кнопка в шапке (рядом с «Назад», справа). По клику инструмент возвращается на первый
   шаг, а Гит пошагово рассказывает про генерацию, ПОДСВЕЧИВАЯ реальные блоки на странице
   (шаги с `target` — data-guide-атрибут) и показывая кликабельность кнопок (`pulse`).
   Показывается новичкам первые `trialDays` дней после регистрации (см. вкладку «Гит» в админке). */

export interface GuideStep { title: string; text: string; target?: string; pulse?: boolean }

export const TOOL_GUIDES: Record<string, GuideStep[]> = {
  'tool-1': [
    { title: 'Привет! Я Гит', text: 'Помогу собрать продающую инфографику для маркетплейса: вынесу характеристики и преимущества прямо на фото товара.' },
    { title: 'Шаг 1 — загрузите фото', text: 'Вот сюда загрузи фото товара. По желанию добавь референс — карточку, стиль которой мне повторить.', target: 'main', pulse: true },
    { title: 'Шаг 2 — характеристики', text: 'После анализа проверь и поправь характеристики. Нажми на поле «Значение» — подскажу подходящие варианты.' },
    { title: 'Готово', text: 'Выбери формат и качество — и я нарисую карточку. Результат сохранится в твоём профиле.' },
  ],
  'tool-2': [
    { title: 'Привет! Я Гит', text: 'Соберу полную карточку товара: фото с разных ракурсов, обложку и SEO-описание под стандарты WB и Ozon.' },
    { title: 'Шаг 1 — фото товара', text: 'Сюда загрузи кадры спереди и сзади (обязательно) и добавь ракурсы — так карточка выйдет детальнее.', target: 'main', pulse: true },
    { title: 'Шаг 2 — характеристики и SEO', text: 'Проверь характеристики (нажми на поле — подскажу значения), а я соберу название и описания.' },
    { title: 'Готово', text: 'Выбери число фото и обложек — и я соберу карточку целиком.' },
  ],
  'tool-3': [
    { title: 'Привет! Я Гит', text: 'Надену твою одежду на модель — без съёмки и студии, за пару секунд.' },
    { title: 'Шаг 1 — два фото', text: 'Загрузи фото человека (модель) и фото товара — вещь на вешалке или на ровном фоне.', target: 'main', pulse: true },
    { title: 'Шаг 2 — характеристики', text: 'Проверь параметры изделия — они помогают мне посадить вещь точно и реалистично.' },
    { title: 'Готово', text: 'Жми «Создать» — примерю вещь на модель, сохранив её лицо, позу и фон.' },
  ],
  'tool-4': [
    { title: 'Привет! Я Гит', text: 'Напишу продающий заголовок и SEO-описание товара под маркетплейс.' },
    { title: 'Шаг 1 — фото', text: 'Загрузи сюда до 3 фото товара — я определю тип и категорию.', target: 'main', pulse: true },
    { title: 'Шаг 2 — характеристики и ключи', text: 'Поправь характеристики и впиши ключевые слова, которые важно вписать в текст.' },
    { title: 'Готово', text: 'Соберу название, короткое и полное описание — их можно сразу скопировать в карточку.' },
  ],
  'tool-5': [
    { title: 'Привет! Я Гит', text: 'Оживлю фото товара — сделаю короткое видео для Reels, Stories и видеообложек.' },
    { title: 'Шаг 1 — фото', text: 'Загрузи кадр товара — он станет первым кадром видео.', target: 'main', pulse: true },
    { title: 'Шаг 2 — движение', text: 'Опиши движение или выбери режим и задай длительность клипа.' },
    { title: 'Готово', text: 'Видео готовится 1–3 минуты — можешь свернуть меня в фон и заняться другим.' },
  ],
  'tool-6': [
    { title: 'Привет! Я Гит', text: 'Уберу фон, выровняю свет и подготовлю чистое студийное фото под маркетплейс.' },
    { title: 'Шаг 1 — фото', text: 'Загрузи сюда снимок товара — остальное я сделаю сам.', target: 'main', pulse: true },
    { title: 'Готово', text: 'Жми эту кнопку — и за секунды верну аккуратное фото на чистом фоне.', target: 'cta', pulse: true },
  ],
  'tool-7': [
    { title: 'Привет! Я Гит', text: 'Создам фото товара с нуля — по твоему описанию и референсам.' },
    { title: 'Шаг 1 — описание', text: 'Опиши сцену вот здесь или выбери быстрый пресет: студия, город, природа, ночь…', target: 'main', pulse: true },
    { title: 'Шаг 2 — референсы', text: 'Добавь 1–5 фото для стиля — я разберу их и соберу промт генерации.' },
    { title: 'Готово', text: 'Жми «Сгенерировать» — и я создам фото. Кнопка активна, когда добавлен хотя бы один референс.', target: 'cta', pulse: true },
  ],
  'tool-8': [
    { title: 'Привет! Я Гит', text: 'Наложу кинематографический свет и эффекты на фото товара — сам товар при этом не меняю.' },
    { title: 'Шаг 1 — фото', text: 'Загрузи сюда снимок товара.', target: 'main', pulse: true },
    { title: 'Шаг 2 — эффект', text: 'Выбери пресет эффекта или добавь референс с нужным светом и атмосферой.' },
    { title: 'Готово', text: 'Жми эту кнопку — перенесу настроение с референса на твой товар.', target: 'cta', pulse: true },
  ],
  'tool-9': [
    { title: 'Привет! Я Гит', text: 'Аккуратно помещу товар на твой фон — с правильным светом, тенями и перспективой.' },
    { title: 'Шаг 1 — два фото', text: 'Загрузи фон (сцену) и фото товара. Товар я разберу сам.', target: 'main', pulse: true },
    { title: 'Шаг 2 — характеристики', text: 'Проверь параметры товара — они помогают мне с масштабом и посадкой в кадр.' },
    { title: 'Готово', text: 'Жми кнопку — соберу кадр твоего товара на выбранном фоне.' },
  ],
  'tool-10': [
    { title: 'Привет! Я Гит', text: 'Нарисую логотип для твоего бренда — по референсам, которые тебе нравятся.' },
    { title: 'Шаг 1 — бренд и цвета', text: 'Впиши сюда название и нишу, задай цвета по ролям: фон, логотип, дополнительный акцент.', target: 'main', pulse: true },
    { title: 'Шаг 2 — референсы', text: 'Добавь 1–4 логотипа, стиль которых мне взять за ориентир (обязательно).' },
    { title: 'Готово', text: 'Жми «Создать логотип» — нарисую несколько концепций на выбор.', target: 'cta', pulse: true },
  ],
}

/* аватар-мордочка Гита */
export function GitAvatar({ size = 40 }: { size?: number }) {
  return (
    <span className="relative shrink-0 flex items-center justify-center rounded-2xl"
      style={{ width: size, height: size, background: 'linear-gradient(145deg,#FFE88C,#F5C800)', boxShadow: '0 4px 16px rgba(245,200,0,0.4)' }}>
      <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-white/85" style={{ top: -size * 0.22, width: size * 0.15, height: size * 0.15 }} />
      <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-[#F5C800]" style={{ top: -size * 0.12, width: size * 0.08, height: size * 0.12 }} />
      <svg viewBox="0 0 24 24" width={size * 0.64} height={size * 0.64} fill="none">
        <circle cx="8.6" cy="10" r="1.7" fill="#1c1c1c" />
        <circle cx="15.4" cy="10" r="1.7" fill="#1c1c1c" />
        <path d="M8 14.4c1.3 1.7 6.7 1.7 8 0" stroke="#1c1c1c" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    </span>
  )
}

const gitCfg = (): GitCfg => ({ ...DEFAULT_GIT, ...(serverConfig().git || {}) })

/* доступность Гита + остаток триала (тикает раз в секунду, когда осталось < суток) */
function useGitTrial() {
  const user = useAuth((s) => s.user)
  const cfg = gitCfg()
  const createdAt = user?.createdAt ?? 0
  const unlimited = cfg.trialDays <= 0
  const endAt = unlimited ? Infinity : createdAt + cfg.trialDays * 86_400_000
  const [now, setNow] = useState(() => Date.now())
  const active = cfg.enabled && (unlimited || (createdAt > 0 && now < endAt))
  useEffect(() => {
    if (!cfg.enabled || unlimited) return
    const iv = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(iv)
  }, [cfg.enabled, unlimited])
  return { cfg, active, unlimited, remainingMs: endAt - now }
}

function fmtRemain(ms: number): string {
  if (ms <= 0) return ''
  const d = Math.floor(ms / 86_400_000)
  if (d >= 1) return `${d} дн`
  const h = Math.floor(ms / 3_600_000) % 24, m = Math.floor(ms / 60_000) % 60, s = Math.floor(ms / 1000) % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/* прямоугольник подсвечиваемого блока (живо обновляется — блоки могут анимироваться/скроллиться) */
function useTargetRect(target: string | undefined, open: boolean, stepKey: number) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (!open || !target) { setRect(null); return }
    const el = document.querySelector<HTMLElement>(`[data-guide="${target}"]`)
    if (!el) { setRect(null); return }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const measure = () => setRect(el.getBoundingClientRect())
    measure()
    const iv = window.setInterval(measure, 120) // следим за анимацией/скроллом
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => { window.clearInterval(iv); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true) }
  }, [target, open, stepKey])
  return rect
}

/* Кнопка Гита в шапке + тур. onRestart возвращает инструмент к первому шагу. */
export default function ToolGuide({ toolId, toolName, onRestart }: { toolId: string; toolName: string; onRestart?: () => void }) {
  const steps = TOOL_GUIDES[toolId]
  const { active, unlimited, remainingMs } = useGitTrial()
  const [open, setOpen] = useState(false)
  const [i, setI] = useState(0)
  const autoTried = useRef(false)

  const start = () => { onRestart?.(); setI(0); setOpen(true) }
  // авто-открытие при первом заходе в инструмент (если включено и триал активен)
  useEffect(() => {
    if (autoTried.current || !steps || !active) return
    autoTried.current = true
    if (!gitCfg().autoOpenFirst) return
    const key = `git_seen_${toolId}`
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, '1')
    const t = window.setTimeout(() => { setI(0); setOpen(true) }, 650)
    return () => window.clearTimeout(t)
  }, [steps, active, toolId])

  if (!steps || !steps.length || !active) return null
  const step = steps[i]
  const last = i === steps.length - 1
  const pulse = step.pulse && gitCfg().pulseButtons

  return (
    <>
      {/* кнопка в шапке — рядом с «Назад», справа */}
      <button onClick={start} title="Как это работает — покажет Гит"
        className="flex items-center gap-1.5 rounded-full border border-[#F5C800]/30 bg-[#F5C800]/[0.06] hover:bg-[#F5C800]/[0.12] pl-1.5 pr-3 py-1.5 text-[12.5px] text-white/80 hover:text-white transition-colors">
        <GitAvatar size={22} />
        <span className="font-semibold">Гит</span>
        {!unlimited && remainingMs > 0 && <span className="text-[11px] text-[#F5C800]/90 tabular-nums border-l border-[#F5C800]/25 pl-2">{fmtRemain(remainingMs)}</span>}
      </button>

      <GuideOverlay open={open} step={step} i={i} total={steps.length} toolName={toolName} pulse={!!pulse}
        onPrev={() => setI((v) => Math.max(0, v - 1))} onNext={() => setI((v) => v + 1)} last={last} onClose={() => setOpen(false)} />
    </>
  )
}

function GuideOverlay({ open, step, i, total, toolName, pulse, onPrev, onNext, last, onClose }: {
  open: boolean; step: GuideStep; i: number; total: number; toolName: string; pulse: boolean
  onPrev: () => void; onNext: () => void; last: boolean; onClose: () => void
}) {
  const rect = useTargetRect(step.target, open, i)
  useEffect(() => {
    if (!open) return
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [open, onClose])

  const pad = 8
  const spot = rect ? { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null
  // позиция карточки-подсказки: под блоком, если снизу есть место, иначе над ним; без блока — снизу по центру
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const below = spot ? spot.top + spot.height + 14 : 0
  const cardBottomAnchored = !spot || below > vh - 220

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* затемнение с «вырезом» вокруг блока — не перехватывает клики (блок остаётся кликабельным) */}
          <motion.svg initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[1900] pointer-events-none" width="100%" height="100%">
            <defs>
              <mask id="git-spot">
                <rect x="0" y="0" width="100%" height="100%" fill="white" />
                {spot && <rect x={spot.left} y={spot.top} width={spot.width} height={spot.height} rx="18" fill="black" />}
              </mask>
            </defs>
            <rect x="0" y="0" width="100%" height="100%" fill="rgba(0,0,0,0.6)" mask="url(#git-spot)" />
          </motion.svg>

          {/* рамка подсветки + пульс кликабельности */}
          {spot && (
            <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
              className="fixed z-[1910] rounded-[18px] pointer-events-none"
              style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height, border: '2px solid #F5C800', boxShadow: '0 0 0 4px rgba(245,200,0,0.15), 0 10px 40px rgba(0,0,0,0.4)' }}>
              {pulse && <>
                <motion.span className="absolute inset-0 rounded-[18px] border-2 border-[#F5C800]"
                  animate={{ opacity: [0.6, 0], scale: [1, 1.06] }} transition={{ duration: 1.3, repeat: Infinity, ease: 'easeOut' }} />
                <motion.span className="absolute -bottom-3 -right-3 w-8 h-8 rounded-full bg-[#F5C800] text-[#111] flex items-center justify-center shadow-lg"
                  animate={{ scale: [1, 0.85, 1] }} transition={{ duration: 1.1, repeat: Infinity }}><MousePointerClick size={16} /></motion.span>
              </>}
            </motion.div>
          )}

          {/* карточка-помощник */}
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className="fixed z-[1950] w-[min(94vw,430px)]"
            style={cardBottomAnchored
              ? { left: '50%', transform: 'translateX(-50%)', bottom: 20 }
              : { left: Math.max(12, Math.min((spot!.left + spot!.width / 2) - 215, (typeof window !== 'undefined' ? window.innerWidth : 400) - 12 - 430)), top: below }}>
            <div className="rounded-3xl border border-[#F5C800]/20 bg-[#242424] p-5 shadow-[0_24px_70px_rgba(0,0,0,0.6)]">
              <div className="flex items-start gap-3">
                <GitAvatar size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#F5C800]"><Sparkles size={11} /> Гит</span>
                    <span className="text-[11px] text-white/35 truncate">· {toolName}</span>
                    <button onClick={onClose} className="ml-auto w-7 h-7 -mr-1 -mt-1 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"><X size={16} /></button>
                  </div>
                  <h4 className="font-['Unbounded'] font-bold text-[16px] mt-1.5 leading-snug">{step.title}</h4>
                </div>
              </div>
              <p className="text-[13.5px] text-white/70 leading-relaxed mt-3">{step.text}</p>
              <div className="flex items-center justify-between gap-3 mt-4">
                <div className="flex gap-1.5">
                  {Array.from({ length: total }).map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-5 bg-[#F5C800]' : 'w-1.5 bg-white/20'}`} />)}
                </div>
                <div className="flex items-center gap-2">
                  {i > 0 && <button onClick={onPrev} className="flex items-center gap-1 rounded-lg border border-white/10 text-white/60 px-3 py-2 text-[12.5px] hover:text-white hover:border-white/25 transition-colors"><ChevronLeft size={14} /> Назад</button>}
                  {last
                    ? <button onClick={onClose} className="rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2 text-[12.5px] hover:bg-[#e0b400] transition-colors">Понятно, поехали!</button>
                    : <button onClick={onNext} className="flex items-center gap-1 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2 text-[12.5px] hover:bg-[#e0b400] transition-colors">Далее <ChevronRight size={14} /></button>}
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
