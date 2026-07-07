import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { PenTool, Image as ImageIcon, Sparkles, X, Plus, Maximize2, CheckCircle2, Palette, Check, Pipette } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio, type Format } from '@/workspace/studioStore'
import { getTool, buildPrompt, toolTotalCost } from '@/workspace/tools'
import { generateImage, hasAIKey, maxVariantsForTool } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ImageZoom from '@/workspace/ImageZoom'
import {
  GRID_BG, Glow, Badge, Steps, FormatPicker, QualityPicker, SettingsGroup, GenerateButton, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, downloadUrl, fileToDataUrl,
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
const MAX_COLORS = 3

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((c, i) => c.toLowerCase() === b[i]?.toLowerCase())
/* Роли цветов по порядку выбора — чтобы пользователь понимал, за что каждый отвечает */
const ROLE = ['фон', 'цвет логотипа', 'акцент']
/* светлый ли цвет (для контраста галочки на свотче) */
const isLightColor = (hex: string) => {
  const h = hex.replace('#', '')
  if (h.length < 6) return false
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 160
}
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

/* Цветовая студия логотипа: палитры + свои цвета + комбинирование (до 3 цветов). */
function ColorStudio({ colors, setColors }: { colors: string[]; setColors: (c: string[]) => void }) {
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
  const has = (c: string) => colors.some((x) => x.toLowerCase() === c.toLowerCase())
  const toggle = (c: string) => {
    if (has(c)) { if (colors.length > 1) setColors(colors.filter((x) => x.toLowerCase() !== c.toLowerCase())) }
    else if (colors.length < MAX_COLORS) setColors([...colors, c])
  }
  const addCustom = (c: string) => {
    const lc = c.toLowerCase()
    const known = [...SWATCHES, ...customColors].some((x) => x.toLowerCase() === lc)
    if (!known) setCustomColors((p) => [...p, c].slice(-10)) // запоминаем в своей палитре
    if (!has(c) && colors.length < MAX_COLORS) setColors([...colors, c])
  }

  return (
    <div className="space-y-4">
      {/* готовые палитры */}
      <div>
        <span className="flex items-center gap-1.5 text-[11px] text-white/40 mb-2"><Palette size={12} /> Готовые палитры</span>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none' }}>
          {PALETTES.map((p) => {
            const on = sameSet(colors, p.colors)
            return (
              <button key={p.id} type="button" onClick={() => setColors(p.colors)}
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

      {/* своя палитра: базовые цвета + добавленные пользователем + свой пикер */}
      <div>
        <span className="text-[11px] text-white/40 mb-2 block">Своя палитра — до {MAX_COLORS} цветов: 1-й — фон, 2-й — цвет логотипа, 3-й — акцент</span>
        <div className="flex flex-wrap gap-2.5">
          {[...SWATCHES, ...customColors].map((c) => {
            const on = has(c)
            return (
              <button key={c} type="button" onClick={() => toggle(c)} title={c}
                className="relative w-9 h-9 rounded-full transition-transform active:scale-95 sm:hover:scale-110"
                style={{ background: c, boxShadow: on ? '0 0 0 2px #1c1c1c, 0 0 0 4px #F5C800' : 'inset 0 0 0 1px rgba(255,255,255,0.15)' }}>
                {on && <Check size={15} strokeWidth={3} className="absolute inset-0 m-auto" style={{ color: isLightColor(c) ? '#111' : '#fff', filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.4))' }} />}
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
              <button type="button" onClick={() => { addCustom(pickHex); setPickerOpen(false) }} disabled={colors.length >= MAX_COLORS && !has(pickHex)}
                className="ml-auto rounded-lg bg-[#F5C800] disabled:bg-white/10 disabled:text-white/30 text-[#111] font-semibold text-[13px] px-4 py-2 transition-colors">
                Добавить цвет
              </button>
            </div>
            {colors.length >= MAX_COLORS && !has(pickHex) && <p className="text-[11px] text-white/35">Уже выбрано {MAX_COLORS} цвета — уберите один, чтобы добавить новый.</p>}
          </div>
        )}
      </div>

      {/* выбранная комбинация */}
      <div className="rounded-xl border border-white/[0.08] bg-[#1c1c1c] p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] uppercase tracking-wider text-white/35">Выбранная комбинация</span>
          <span className="text-[10px] text-white/35">{colors.length} / {MAX_COLORS}</span>
        </div>
        <div className="h-7 rounded-lg mb-2.5 border border-white/10" style={{ background: colors.length > 1 ? `linear-gradient(90deg, ${colors.join(', ')})` : colors[0] }} />
        <div className="flex flex-wrap gap-1.5">
          {colors.map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 rounded-full bg-[#2e2e2e] border border-white/10 pl-1.5 pr-2 py-1">
              <span className="w-3.5 h-3.5 rounded-full border border-black/30" style={{ background: c }} />
              <span className="text-[10.5px] text-white/55">{ROLE[i]}</span>
              <span className="text-[10.5px] text-white/35 uppercase">{c}</span>
              {colors.length > 1 && <button type="button" onClick={() => setColors(colors.filter((_, idx) => idx !== i))} className="text-white/30 hover:text-white"><X size={11} /></button>}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function LogoCreation() {
  const s = useStudio()
  const tool = getTool('tool-10')
  const [step, setStep] = useState(1)
  const [brand, setBrand] = useState('')
  const [niche, setNiche] = useState('')
  const [colors, setColors] = useState<string[]>(['#1C1C1C', '#F5C800'])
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

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    loader.start('Создаём логотип…', 16 * count)
    const fbc = fb && (fb.aspects.length || fb.comment) ? ` Исправь: ${[...fb.aspects, fb.comment].filter(Boolean).join('; ')}.` : ''
    const base = buildPrompt('tool-10', { type: niche || 'магазин', category: '', specs: [], text: '', format, styleMode: 'inspire', hasRef: refs.length > 0 })
      + (colors.length > 1
        ? ` Цвета строго по ролям: ${colors.map((c, i) => `${c} — ${['фон', 'основной цвет логотипа', 'дополнительный акцент'][i]}`).join(', ')}.`
        : ` Фон: ${colors[0]}, цвет самого логотипа подбери контрастным и гармоничным к фону.`)
      + ` Название бренда: "${brand || 'BRAND'}" — встрой текст аккуратно и читаемо. Векторная эстетика, без фотореализма, профессиональный брендинг.`
      + ' Стиль, формы и характер знака возьми с приложенных референсов — они главный ориентир.' + fbc
    const out: string[] = []
    for (let i = 0; i < count; i++) {
      try { if (!hasAIKey()) throw new Error('NO'); out.push(await generateImage(base + ` Вариант концепции ${i + 1}.`, refs, { toolId: 'tool-10', stageId: 'generate', cost: toolTotalCost('tool-10'), toolName: tool.name, kind: 'image' })) }
      catch { /* пропускаем неудавшийся вариант */ }
    }
    loader.stop()
    setResults(out)
    if (out.length) setGenId(s.addGeneration({ toolId: 'tool-10', toolName: tool.name, kind: 'image', image: out[0], images: out, meta: { format, quality, count } }))
    setStep(2); s.setToast({ text: 'Логотипы готовы!', icon: 'sparkles' })
  }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем заново…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setResults([]) }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5"><PageBack /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Логотип для вашего бренда</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">Задайте название и загрузите референсы — нейросеть нарисует несколько концепций</p></div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4"><label className="block text-[13px] font-semibold uppercase tracking-wider text-white/75 mb-2">Название бренда <span className="text-[#F5C800]">*</span></label><input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Например, NORDVIK" className="w-full bg-transparent outline-none text-[15px] placeholder:text-white/30" /></div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4"><label className="block text-[13px] font-semibold uppercase tracking-wider text-white/75 mb-2">Ниша / товар — необязательно</label><input value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="Например, одежда" className="w-full bg-transparent outline-none text-[15px] placeholder:text-white/30" /></div>
              </div>
              <SettingsGroup label="Референсы — от 1 до 4 (обязательно)">
                <p className="text-[12px] text-white/40 -mt-1.5 mb-2.5">Загрузите хотя бы один пример логотипа или фирменного стиля — нейросеть возьмёт с него формы и характер знака</p>
                <div className="flex flex-wrap gap-3 sm:items-start">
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
                    <button onClick={() => input.current?.click()} className="w-20 h-20 sm:w-32 sm:h-32 rounded-xl border-2 border-dashed border-white/15 hover:border-[#F5C800]/50 flex flex-col items-center justify-center gap-1 text-white/40 transition-colors">
                      <Plus size={26} className="text-[#F5C800]/80" /><span className="font-['Unbounded'] font-semibold text-[11px] text-white/80">{refs.length}/4</span>
                    </button>
                  )}
                </div>
                <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { Array.from(e.target.files || []).forEach((f) => fileToDataUrl(f, (u) => setRefs((p) => [...p, u].slice(0, 4)))); e.target.value = '' }} />
              </SettingsGroup>
              <SettingsGroup label="Цвета и палитра">
                <ColorStudio colors={colors} setColors={setColors} />
              </SettingsGroup>
              <SettingsGroup label="Формат"><FormatPicker value={format} onChange={setFormat} formats={['1:1', '4:3', '16:9']} /></SettingsGroup>
              <SettingsGroup label="Качество"><QualityPicker value={quality} onChange={setQuality} /></SettingsGroup>
              <SettingsGroup label="Количество концепций">
                <CountPicker value={count} onChange={setCount} counts={COUNTS} />
                <p className="text-[12px] text-white/40 mt-2.5 text-center">До {maxV} вариантов — зависит от модели, выбранной в админке</p>
              </SettingsGroup>
              <div className="flex flex-col items-end mt-9">
                <GenerateButton onClick={() => run()} disabled={!brand.trim() || !refs.length} icon={Sparkles}>Создать логотип · {cost} ★</GenerateButton>
                {(!brand.trim() || !refs.length) && <p className="text-[11.5px] text-white/35 mt-2">{!brand.trim() ? 'Укажите название бренда' : 'Загрузите хотя бы один референс'}</p>}
              </div>
            </motion.div>
          )}

          {step === 2 && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><Badge icon={CheckCircle2}>ГОТОВО</Badge><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">Концепции логотипа</h2><p className="text-white/50 text-sm mt-2">Выберите вариант и скачайте</p></div>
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
              <ResultActions onDownload={() => results[0] && downloadUrl(results[0], 'airoom-logo.png')} onShare={() => { navigator.clipboard?.writeText(location.href); s.setToast({ text: 'Ссылка скопирована', icon: 'link-2' }) }} onRetry={startOver} />
            </motion.div>
          )}
        </div>
      </div>

      <ImageZoom src={zoom} onClose={() => setZoom(null)} alt="Логотип" />

      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
