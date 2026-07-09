import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { PenTool, Image as ImageIcon, Sparkles, X, Plus, Maximize2, Palette, Pipette } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, toolTotalCost, fillGenPrompt, formatPhrase } from '@/workspace/tools'
import { generateImage, analyzeReference, hasAIKey, maxVariantsForTool } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import ImageZoom from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, downloadImageAtRes, fileToDataUrl, useImageDrop,
  RATIO_CSS, FeedbackModal, variantCounts, CountPicker, type Res, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Параметры', icon: PenTool }, { n: 2, label: 'Варианты', icon: ImageIcon }]
const MSGS = ['Изучаем бренд…', 'Подбираем формы…', 'Рисуем знак…', 'Настраиваем цвета…', 'Готовим мокапы…']
/* Готовые палитры — подобранные сочетания (фон → цвет логотипа → акцент). */
type Palette = { id: string; name: string; colors: string[] }
const PALETTES: Palette[] = [
  { id: 'gold', name: 'Золото', colors: ['#F5C800', '#1C1C1C'] },
  { id: 'neon', name: 'Неон', colors: ['#00F0FF', '#FF007F'] },
  { id: 'emerald', name: 'Изумруд', colors: ['#10B981', '#053B2C'] },
  { id: 'sunset', name: 'Закат', colors: ['#FF7A00', '#FF2D78'] },
  { id: 'ocean', name: 'Океан', colors: ['#38BDF8', '#0353A4'] },
  { id: 'berry', name: 'Ягода', colors: ['#E11D48', '#7C3AED'] },
  { id: 'royal', name: 'Премиум', colors: ['#C8A24A', '#0E1B33'] },
  { id: 'mono', name: 'Монохром', colors: ['#FFFFFF', '#9CA3AF', '#111111'] },
]
/* Расширенный набор отдельных цветов для ручного комбинирования. */
const SWATCHES = ['#F5C800', '#FF7A00', '#FF2D78', '#E11D48', '#7C3AED', '#2563EB', '#38BDF8', '#10B981', '#00FF66', '#FFFFFF', '#9CA3AF', '#111111']

/* Роли цветов — явные слоты: пользователь назначает цвет конкретной роли, а не порядку выбора.
   Слот «Фон» обязателен; «Логотип» и «Доп. цвет» можно оставить пустыми (AI подберёт сам). */
type ColorSlots = [string, string | null, string | null]
const ROLES = ['Фон', 'Логотип', 'Доп. цвет'] as const
const ROLE_HINT = ['подложка знака', 'цвет самого знака и текста', 'акцентные детали'] as const
const slotsEqualPalette = (s: ColorSlots, p: string[]) =>
  s.filter(Boolean).length === p.length && p.every((c, i) => (s[i] || '').toLowerCase() === c.toLowerCase())
/* HSL ⇄ HEX — для собственного пикера цвета: нативный input type=color
   на части мобильных браузеров не открывается, поэтому пикер свой на слайдерах */
function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100, ln = l / 100
  const a = sn * Math.min(ln, 1 - ln)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const c = ln - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))
    return Math.round(255 * c).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase()
}
function hexToHsl(hex: string): [number, number, number] {
  const h6 = hex.replace('#', '')
  const r = parseInt(h6.slice(0, 2), 16) / 255, g = parseInt(h6.slice(2, 4), 16) / 255, b = parseInt(h6.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)]
}

/* Цветовая студия логотипа: слоты-роли (Фон / Логотип / Доп. цвет) + палитры + свои цвета.
   Клик по роли выбирает её, клик по цвету — назначает выбранной роли и переходит к следующей пустой. */
function ColorStudio({ slots, setSlots }: { slots: ColorSlots; setSlots: (c: ColorSlots) => void }) {
  const [active, setActive] = useState(0) // какая роль сейчас получает цвет
  const [customColors, setCustomColors] = useState<string[]>([]) // своя палитра — добавленные пользователем цвета
  const [pickerOpen, setPickerOpen] = useState(false)
  const [hue, setHue] = useState(48)
  const [sat, setSat] = useState(96)
  const [lig, setLig] = useState(48)
  const [hexText, setHexText] = useState(hslToHex(48, 96, 48))
  const pickHex = hslToHex(hue, sat, lig)
  const setSlider = (h: number, sv: number, lv: number) => { setHue(h); setSat(sv); setLig(lv); setHexText(hslToHex(h, sv, lv)) }
  const onHexType = (v: string) => {
    setHexText(v)
    const m = /^#?([0-9a-f]{6})$/i.exec(v.trim())
    if (m) { const [h, sv, lv] = hexToHsl('#' + m[1]); setHue(h); setSat(sv); setLig(lv) }
  }
  /* назначить цвет активной роли и перейти к следующей незаполненной */
  const assign = (c: string) => {
    const next = [...slots] as ColorSlots
    next[active] = c
    setSlots(next)
    const empty = [0, 1, 2].find((i) => i !== active && !next[i])
    if (empty !== undefined) setActive(empty)
  }
  const clearSlot = (i: number) => { if (i === 0) return; const next = [...slots] as ColorSlots; next[i] = null; setSlots(next); setActive(i) }
  const usedBy = (c: string) => slots.findIndex((x) => (x || '').toLowerCase() === c.toLowerCase())
  const addCustom = (c: string) => {
    const known = [...SWATCHES, ...customColors].some((x) => x.toLowerCase() === c.toLowerCase())
    if (!known) setCustomColors((p) => [...p, c].slice(-10)) // запоминаем в своей палитре
    assign(c)
  }

  return (
    <div className="space-y-4">
      {/* слоты-роли: сначала выбираете роль, потом цвет */}
      <div>
        <span className="text-[11px] text-white/40 mb-2 block">Шаг 1 — выберите роль, шаг 2 — назначьте ей цвет из палитры ниже</span>
        <div className="grid grid-cols-3 gap-2">
          {ROLES.map((r, i) => {
            const on = active === i
            const c = slots[i]
            return (
              <button key={r} type="button" onClick={() => setActive(i)}
                className="relative rounded-xl border px-3 py-2.5 text-left transition-colors"
                style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#242424' }}>
                <span className="flex items-center gap-2">
                  {c
                    ? <span className="w-6 h-6 rounded-full border border-black/30 shrink-0" style={{ background: c }} />
                    : <span className="w-6 h-6 rounded-full border border-dashed border-white/25 shrink-0 flex items-center justify-center text-white/30"><Plus size={12} /></span>}
                  <span className="min-w-0">
                    <span className={`block text-[12.5px] font-semibold truncate ${on ? 'text-white' : 'text-white/75'}`}>{r}{i === 0 && <span className="text-[#F5C800]"> *</span>}</span>
                    <span className="block text-[10px] text-white/35 truncate">{c ? c.toUpperCase() : i === 0 ? ROLE_HINT[0] : 'AI подберёт сам'}</span>
                  </span>
                </span>
                {c && i > 0 && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); clearSlot(i) }} title="Очистить" className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center text-white/30 hover:text-[#EF4444]"><X size={12} /></span>}
              </button>
            )
          })}
        </div>
      </div>

      {/* готовые палитры — заполняют роли разом */}
      <div>
        <span className="flex items-center gap-1.5 text-[11px] text-white/40 mb-2"><Palette size={12} /> Готовые палитры — заполняют все роли сразу</span>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none' }}>
          {PALETTES.map((p) => {
            const on = slotsEqualPalette(slots, p.colors)
            return (
              <button key={p.id} type="button" onClick={() => { setSlots([p.colors[0], p.colors[1] ?? null, p.colors[2] ?? null]); setActive(0) }}
                className="snap-start shrink-0 flex items-center gap-2 rounded-xl border pl-2 pr-3 py-2 transition-colors"
                style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', background: on ? 'rgba(245,200,0,0.08)' : '#242424' }}>
                <span className="flex">{p.colors.map((c, i) => (
                  <span key={i} className="w-4 h-4 rounded-full border border-black/30" style={{ background: c, marginLeft: i ? -6 : 0, zIndex: p.colors.length - i }} />
                ))}</span>
                <span className={`text-[12px] whitespace-nowrap ${on ? 'text-white' : 'text-white/65'}`}>{p.name}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* цвета: клик назначает выбранной роли */}
      <div>
        <span className="text-[11px] text-white/40 mb-2 block">Цвет для роли «{ROLES[active]}»</span>
        <div className="flex flex-wrap gap-2.5">
          {[...SWATCHES, ...customColors].map((c) => {
            const slotIdx = usedBy(c)
            const on = slotIdx !== -1
            return (
              <button key={c} type="button" onClick={() => assign(c)} title={on ? `${c} — ${ROLES[slotIdx]}` : c}
                className="relative w-9 h-9 rounded-full transition-transform active:scale-95 sm:hover:scale-110"
                style={{ background: c, boxShadow: on ? '0 0 0 2px #1c1c1c, 0 0 0 4px #F5C800' : 'inset 0 0 0 1px rgba(255,255,255,0.15)' }}>
                {on && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-0.5 rounded-full bg-[#F5C800] text-[#111] text-[8.5px] font-bold flex items-center justify-center border border-[#1c1c1c]">{ROLES[slotIdx][0]}</span>}
              </button>
            )
          })}
          {/* свой цвет — собственный пикер на слайдерах (работает на любых устройствах,
              в отличие от нативного input type=color, который на мобильных часто не открывается) */}
          <button type="button" title="Свой цвет" onClick={() => setPickerOpen(!pickerOpen)}
            className="relative w-9 h-9 rounded-full flex items-center justify-center text-white/70 active:scale-95 sm:hover:scale-110 transition-transform"
            style={{ background: 'conic-gradient(from 0deg,#FF2D78,#F5C800,#10B981,#38BDF8,#7C3AED,#FF2D78)', boxShadow: pickerOpen ? '0 0 0 2px #1c1c1c, 0 0 0 4px #F5C800' : 'none' }}>
            <span className="w-7 h-7 rounded-full bg-[#242424] flex items-center justify-center pointer-events-none"><Pipette size={14} /></span>
          </button>
        </div>
        {pickerOpen && (
          <div className="mt-3 rounded-xl border border-white/10 bg-[#1c1c1c] p-3.5 space-y-3">
            <style>{`
              .lg-range{-webkit-appearance:none;appearance:none;width:100%;height:12px;border-radius:9999px;outline:none;cursor:pointer}
              .lg-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:20px;height:20px;border-radius:9999px;background:#fff;border:3px solid #1c1c1c;box-shadow:0 1px 4px rgba(0,0,0,.5)}
              .lg-range::-moz-range-thumb{width:14px;height:14px;border-radius:9999px;background:#fff;border:3px solid #1c1c1c;box-shadow:0 1px 4px rgba(0,0,0,.5)}
            `}</style>
            <div className="space-y-2.5">
              <input type="range" min={0} max={360} value={hue} aria-label="Оттенок" onChange={(e) => setSlider(+e.target.value, sat, lig)} className="lg-range" style={{ background: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }} />
              <input type="range" min={0} max={100} value={sat} aria-label="Насыщенность" onChange={(e) => setSlider(hue, +e.target.value, lig)} className="lg-range" style={{ background: `linear-gradient(90deg, hsl(${hue},0%,${lig}%), hsl(${hue},100%,${lig}%))` }} />
              <input type="range" min={0} max={100} value={lig} aria-label="Яркость" onChange={(e) => setSlider(hue, sat, +e.target.value)} className="lg-range" style={{ background: `linear-gradient(90deg,#000, hsl(${hue},${sat}%,50%), #fff)` }} />
            </div>
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 shrink-0 rounded-full border border-white/15" style={{ background: pickHex }} />
              <input value={hexText} onChange={(e) => onHexType(e.target.value)} spellCheck={false} aria-label="HEX-код цвета"
                className="w-28 rounded-lg border border-white/10 bg-[#242424] px-3 py-2 text-[13px] uppercase text-white outline-none focus:border-[#F5C800]/60" />
              <button type="button" onClick={() => { addCustom(pickHex); setPickerOpen(false) }}
                className="ml-auto rounded-lg bg-[#F5C800] text-[#111] font-semibold text-[13px] px-4 py-2 transition-colors">
                Назначить роли «{ROLES[active]}»
              </button>
            </div>
          </div>
        )}
      </div>

      {/* итоговая комбинация по ролям */}
      <div className="rounded-xl border border-white/[0.08] bg-[#1c1c1c] p-3">
        <span className="text-[10px] uppercase tracking-wider text-white/35 block mb-2">Итоговая комбинация</span>
        <div className="h-7 rounded-lg mb-2.5 border border-white/10" style={{ background: slots.filter(Boolean).length > 1 ? `linear-gradient(90deg, ${slots.filter(Boolean).join(', ')})` : slots[0] }} />
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map((r, i) => (
            <span key={r} className="inline-flex items-center gap-1.5 rounded-full bg-[#2e2e2e] border border-white/10 pl-1.5 pr-2 py-1">
              {slots[i]
                ? <span className="w-3.5 h-3.5 rounded-full border border-black/30" style={{ background: slots[i]! }} />
                : <span className="w-3.5 h-3.5 rounded-full border border-dashed border-white/25" />}
              <span className="text-[10.5px] text-white/55">{r}</span>
              <span className="text-[10.5px] text-white/35 uppercase">{slots[i] || 'AI подберёт'}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function LogoCreation() {
  const s = useStudio()
  const navigate = useNavigate()
  const tool = getTool('tool-10')
  const [step, setStep] = useState(1)
  const [brand, setBrand] = useState('')
  const [niche, setNiche] = useState('')
  const [slots, setSlots] = useState<ColorSlots>(['#1C1C1C', '#F5C800', null])
  const [format, setFormat] = useState<Format>('1:1')
  const [quality, setQuality] = useState<Res>('2k')
  const [count, setCount] = useState(4)
  const cost = toolTotalCost('tool-10') * count
  const maxV = maxVariantsForTool('tool-10')
  const COUNTS = variantCounts(maxV, 2)
  useEffect(() => { setCount((c) => Math.min(c, maxV)) }, [maxV])
  const [refs, setRefs] = useState<string[]>([])
  const [results, setResults] = useState<string[]>([])
  const [zoom, setZoom] = useState<string | null>(null)
  const [genId, setGenId] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  useEffect(() => { s.setTool('tool-10') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])
  const { dropProps, isOver } = useImageDrop((f) => fileToDataUrl(f, (u) => setRefs((p) => [...p, u].slice(0, 4))), refs.length >= 4)

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    if (!refs.length) { s.setToast({ text: 'Добавьте хотя бы один референс', icon: 'cpu' }); return }
    if (!s.beginBgGen('tool-10', tool.name)) { s.setToast({ text: 'Уже идёт генерация в фоне — дождитесь её завершения', icon: 'cpu' }); return }
    loader.start('Создаём логотип…', 16 * count, { phase: 'analyze', image: refs[0], renderImage: refs[0] })
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    // цвета по ролям — единой строкой и для промта «Анализ» ({colors}), и для резервного шаблона
    const colorsStr = [
      `фон: ${slots[0]}`,
      slots[1] ? `основной цвет логотипа: ${slots[1]}` : 'основной цвет логотипа: подобрать контрастным и гармоничным к фону',
      slots[2] ? `дополнительный цвет (акценты): ${slots[2]}` : null,
    ].filter(Boolean).join('; ')

    /* Два запроса, как у Инфографики: №1 — промт «Анализ» + референсы (обязательны) →
       готовый промт генерации; №2 — этот промт (с подставленными данными) БЕЗ изображений —
       логотип рисуется с нуля. Резервного шаблона нет: без референсов генерация не запускается. */
    let basePrompt = ''
    try { if (hasAIKey()) basePrompt = await analyzeReference(refs, 'tool-10', undefined, { guard: false }) }
    catch { /* обработка ниже */ }
    if (!basePrompt) { loader.stop(); s.cancelBgGen(); s.setToast({ text: 'Анализ референса не удался — попробуйте ещё раз', icon: 'cpu' }); return }
    loader.setPrompt(basePrompt)
    const base = fillGenPrompt(basePrompt, {
      type: niche || 'магазин', category: '', specs: '', advantages: '', wishes: '',
      format: `${format} (${formatPhrase(format)})`, resolution: quality.toUpperCase(), lang: 'Russian (русский)', color: '',
      brand: brand || 'BRAND', colors: colorsStr,
    }) + fbc
    const genImages: string[] = [] // готовый промт — изображения к запросу №2 не прикладываются
    const out: string[] = []
    for (let i = 0; i < count; i++) {
      try { if (!hasAIKey()) throw new Error('NO'); out.push(await generateImage(base + ` Вариант концепции ${i + 1}.`, genImages, { toolId: 'tool-10', stageId: 'generate', cost: toolTotalCost('tool-10'), toolName: tool.name, kind: 'image' }, { quality })) }
      catch { /* пропускаем неудавшийся вариант */ }
    }
    loader.stop()
    setResults(out)
    if (out.length) setGenId(s.addGeneration({ toolId: 'tool-10', toolName: tool.name, kind: 'image', image: out[0], images: out, meta: { format, quality, count } }))
    s.endBgGen(out.length > 0)
    setStep(2); s.setToast({ text: 'Логотипы готовы!', icon: 'sparkles' })
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setResults([]) }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-10" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Логотип для вашего бренда</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Задайте название и загрузите референсы — нейросеть нарисует несколько концепций</p></div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div data-guide="main" className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4"><label className="block text-[13px] font-semibold uppercase tracking-wider text-white/75 mb-2">Название бренда <span className="text-[#F5C800]">*</span></label><input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Например, NORDVIK" className="w-full bg-transparent outline-none text-[15px] placeholder:text-white/30" /></div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4"><label className="block text-[13px] font-semibold uppercase tracking-wider text-white/75 mb-2">Ниша / товар — необязательно</label><input value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="Например, одежда" className="w-full bg-transparent outline-none text-[15px] placeholder:text-white/30" /></div>
              </div>
              <SettingsGroup label="Референсы — от 1 до 4 (обязательно)">
                <p className="text-[12px] text-white/40 -mt-1.5 mb-2.5">Загрузите хотя бы один пример логотипа или фирменного стиля — нейросеть возьмёт с него формы и характер знака</p>
                <div className="flex flex-wrap gap-3 sm:items-start" {...dropProps}>
                  {refs.map((r, i) => (
                    <div key={i} className="w-20 sm:w-32">
                      <div className="relative w-20 h-20 sm:w-full sm:h-32 rounded-xl overflow-hidden border border-white/10 bg-white">
                        <img src={r} alt="референс" className="w-full h-full object-contain" />
                        <button onClick={() => setRefs(refs.filter((_, idx) => idx !== i))} className="sm:hidden absolute top-1 right-1 bg-black/60 hover:bg-red-600 rounded-full p-0.5 transition-colors"><X size={12} /></button>
                      </div>
                      <div className="hidden sm:block"><ResetButton onClick={() => setRefs(refs.filter((_, idx) => idx !== i))} /></div>
                    </div>
                  ))}
                  {refs.length < 4 && (
                    <button onClick={() => input.current?.click()} className={`w-20 h-20 sm:w-32 sm:h-32 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 text-white/40 transition-colors ${isOver ? 'border-[#F5C800] bg-[#F5C800]/[0.08]' : 'border-white/15 hover:border-[#F5C800]/50'}`}>
                      <Plus size={26} className="text-[#F5C800]/80" /><span className="font-['Unbounded'] font-semibold text-[11px] text-white/80">{refs.length}/4</span>
                    </button>
                  )}
                </div>
                <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { Array.from(e.target.files || []).forEach((f) => fileToDataUrl(f, (u) => setRefs((p) => [...p, u].slice(0, 4)))); e.target.value = '' }} />
              </SettingsGroup>
              <SettingsGroup label="Цвета и палитра">
                <ColorStudio slots={slots} setSlots={setSlots} />
              </SettingsGroup>
              <SettingsGroup label="Формат"><FormatPicker value={format} onChange={setFormat} formats={['1:1', '4:3', '16:9']} /></SettingsGroup>
              <SettingsGroup label="Качество"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>
              <SettingsGroup label="Количество концепций">
                <CountPicker value={count} onChange={setCount} counts={COUNTS} />
              </SettingsGroup>
              <div className="flex flex-col items-end mt-9">
                <GenerateButton dataGuide="cta" onClick={() => run()} disabled={!brand.trim() || !refs.length} icon={Sparkles}>Создать логотип · {cost} ★</GenerateButton>
                {(!brand.trim() || !refs.length) && <p className="text-[11.5px] text-white/35 mt-2">{!brand.trim() ? 'Укажите название бренда' : 'Загрузите хотя бы один референс'}</p>}
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Концепции логотипа</h2><p className="text-white/50 text-sm mt-2">Выберите вариант и скачайте</p></div>
              {results.length ? (
                <div className="grid grid-cols-2 gap-3">
                  {results.map((r, i) => (
                    <motion.button key={i} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.08 }} onClick={() => setZoom(r)} className="group relative rounded-2xl overflow-hidden border border-white/[0.08] bg-white" style={{ aspectRatio: RATIO_CSS[format] }}>
                      <img src={r} alt={`лого ${i + 1}`} className="w-full h-full object-contain" />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 flex items-center justify-center transition-colors"><Maximize2 size={20} className="opacity-0 group-hover:opacity-100 text-white transition-opacity" /></div>
                    </motion.button>
                  ))}
                </div>
              ) : <p className="text-center text-white/40 text-sm">Не удалось сгенерировать — попробуйте ещё раз.</p>}
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} />
              <ResultActions onDownload={() => results[0] && downloadImageAtRes(results[0], quality, `airoom-logo-${quality}.png`)} onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} />
            </motion.div>
          )}
        </div>
      </div>

      <ImageZoom src={zoom} onClose={() => setZoom(null)} alt="Логотип" />

      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} visual={loader.visual} onBack={() => navigate('/app')} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
