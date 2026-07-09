import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { MessageSquareText, FileText, UploadCloud, CheckCircle2, Copy, Check, Sparkles, ClipboardCopy, Loader2, ImagePlus, ArrowRight, RotateCw, SlidersHorizontal, Plus, X, Lightbulb } from 'lucide-react'
import { PageBack } from '@/workspace/WorkNav'
import { useStudio } from '@/workspace/studioStore'
import { getTool, toolTotalCost } from '@/workspace/tools'
import { detectProduct, generateSeo, regenerateDescription, suggestVariantOptions, hasAIKey, type ProductSpec, type SeoText, type Lang } from '@/lib/ai'
import StudioToast from '@/workspace/StudioToast'
import ToolGuide from '@/workspace/GenGuide'
import {
  GRID_BG, Glow, Badge, Steps, SettingsGroup, LangPicker, ResetButton,
  GenOverlay, RateRow, ResultActions, useLoader, useFeedbackFlow, fileToDataUrl,
  FeedbackModal, type Feedback,
} from '@/workspace/wizardKit'

const STEP_DEF = [{ n: 1, label: 'Данные', icon: MessageSquareText }, { n: 2, label: 'Описание', icon: FileText }]
const MSGS = ['Анализируем фотографии товара…', 'Изучаем конкурентов на маркетплейсах…', 'Подбираем ключевые слова…', 'Составляем структуру описания…', 'Финальная SEO-оптимизация…']
const AI_IDEA_LIMIT = 5 // лимит прокрутки «AI идея» за сессию

/* Редактируемая карточка результата — единый стиль с «Полной карточкой товара»
   (заголовок + подсказка, поле в тёмном боксе, счётчик символов) + кнопка «Копировать». */
function SeoCard({ title, hint, value, onChange, rows = 2, limit, action }: { title: string; hint: string; value: string; onChange: (v: string) => void; rows?: number; limit: number; action?: React.ReactNode }) {
  const [done, setDone] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500) }
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div><h4 className="text-sm font-semibold">{title}</h4><p className="text-[12px] text-white/45 mt-0.5">{hint}</p></div>
        <div className="flex items-center gap-2 shrink-0">
          {action}
          <button onClick={copy} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] transition-colors" style={{ borderColor: done ? '#F5C800' : 'rgba(255,255,255,0.1)', color: done ? '#F5C800' : 'rgba(255,255,255,0.6)' }}>{done ? <Check size={13} /> : <Copy size={13} />}{done ? 'Успешно' : 'Копировать'}</button>
        </div>
      </div>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-[#F5C800]/50 resize-y" />
      <div className={`text-right text-[11px] mt-1.5 ${value.length > limit * 0.9 ? 'text-[#F5C800]' : 'text-white/25'}`}>{value.length} / {limit} символов</div>
    </div>
  )
}

export default function GptDescription() {
  const s = useStudio()
  const tool = getTool('tool-4')
  const cost = toolTotalCost('tool-4')
  const [step, setStep] = useState(1)
  const [photos, setPhotos] = useState<string[]>([])
  const [detecting, setDetecting] = useState(false)
  const [analyzed, setAnalyzed] = useState(false) // этап 1 пройден → «Далее» доступна
  const [type, setType] = useState('')
  const [category, setCategory] = useState('')
  const [specs, setSpecs] = useState<ProductSpec[]>([])
  const [wishes, setWishes] = useState('')
  const [seo, setSeo] = useState<SeoText | null>(null)
  const [title, setTitle] = useState('')
  const [short, setShort] = useState('')
  const [full, setFull] = useState('')
  const [genId, setGenId] = useState<string | null>(null)
  const [idea, setIdea] = useState(false)
  const [ideaUses, setIdeaUses] = useState(0)
  const [lang, setLang] = useState<Lang>('ru')
  const input = useRef<HTMLInputElement>(null)
  const loader = useLoader(MSGS)
  /* AI-варианты значения характеристики — как в Инфографике: клик по полю «Значение» →
     3 предложения, кэш по названию. Антифрод: 15/сессия (guardFree) + серверный лимит options. */
  const [suggestIdx, setSuggestIdx] = useState<number | null>(null)
  const [suggestCache, setSuggestCache] = useState<Record<string, string[]>>({})
  const [suggestLoading, setSuggestLoading] = useState(false)
  const openSuggest = async (i: number) => {
    setSuggestIdx(i)
    const label = specs[i]?.label.trim()
    if (!label || suggestCache[label] || !hasAIKey()) return
    setSuggestLoading(true)
    try {
      const opts = await suggestVariantOptions(label, { type: type || category }, { toolId: 'tool-4', stageId: 'options', cost: 0, toolName: tool.name, kind: 'text' })
      setSuggestCache((p) => ({ ...p, [label]: opts.slice(0, 3) }))
    } catch { /* сбой/лимит — кэш не пишем, следующий клик попробует снова */ }
    finally { setSuggestLoading(false) }
  }
  useEffect(() => { s.setTool('tool-4') }, []) // eslint-disable-line
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step])

  // загрузка фото НЕ запускает анализ автоматически — только сохраняет (как в инфографике)
  const addPhotos = (urls: string[]) => { setPhotos((prev) => [...prev, ...urls].slice(0, 3)); setAnalyzed(false) }

  // этап 1: «Начать анализ» — нейросеть по фото определяет тип и категорию (не авто)
  const detect = async () => {
    if (!hasAIKey()) { s.setToast({ text: 'AI-ключ не задан — заполните вручную', icon: 'cpu' }); setAnalyzed(true); return }
    if (!photos.length) return
    setDetecting(true)
    try {
      const d = await detectProduct(photos[0], { toolId: 'tool-4', stageId: 'detect', cost: 0, toolName: tool.name, kind: 'text' })
      setType(d.type); setCategory(d.category); setSpecs(d.specs)
      s.setToast(d.type || d.category ? { text: 'AI определил товар!', icon: 'sparkles' } : { text: 'Не удалось определить — заполните вручную', icon: 'cpu' })
    } catch { s.setToast({ text: 'Не удалось определить товар', icon: 'cpu' }) }
    finally { setDetecting(false); setAnalyzed(true) }
  }

  const run = async (fb?: Feedback) => {
    if (cost > 0 && s.balance + s.subLeft < cost) { s.setToast({ text: 'Недостаточно звёзд — пополните баланс', icon: 'cpu' }); return }
    loader.start('Генерируем описание…', 10)
    const extra = [wishes, ...(fb ? [...fb.aspects, fb.comment] : [])].filter(Boolean).join('; ')
    const advList = extra ? [extra] : []
    let out: SeoText
    try {
      if (!hasAIKey()) throw new Error('NO')
      out = await generateSeo(category, type, specs, advList, { toolId: 'tool-4', stageId: 'seo', cost, toolName: tool.name, kind: 'text' }, lang)
    } catch {
      out = { title: `${type || 'Товар'} — купить выгодно`, short: 'Качественный товар по выгодной цене с быстрой доставкой и гарантией.', full: '✦ Высокое качество и надёжность\n✦ Быстрая доставка по всей России\n✦ Гарантия и поддержка покупателей\n✦ Проверено тысячами клиентов' }
    }
    loader.stop(); setSeo(out); setTitle(out.title); setShort(out.short); setFull(out.full)
    setGenId(s.addGeneration({ toolId: 'tool-4', toolName: tool.name, kind: 'text', text: `${out.title}\n\n${out.short}\n\n${out.full}`, meta: { lang } }))
    setStep(2); s.setToast({ text: 'Описание готово!', icon: 'sparkles' })
  }
  const aiIdea = async () => {
    if (ideaUses >= AI_IDEA_LIMIT) { s.setToast({ text: `Лимит AI-идей исчерпан (${AI_IDEA_LIMIT} на сессию)`, icon: 'cpu' }); return }
    setIdea(true)
    try { const f = await regenerateDescription(category, type, specs, undefined, lang); setFull(f); setIdeaUses((n) => n + 1); s.setToast({ text: 'Сгенерирована альтернативная идея!', icon: 'sparkles' }) }
    catch { /* без изменений */ } finally { setIdea(false) }
  }
  const copyAll = () => { navigator.clipboard?.writeText(`НАЗВАНИЕ:\n${title}\n\nКРАТКОЕ ОПИСАНИЕ:\n${short}\n\nПОЛНОЕ ОПИСАНИЕ:\n${full}`); s.setToast({ text: 'Все тексты скопированы!', icon: 'copy' }) }
  const fbFlow = useFeedbackFlow((fb) => { s.setToast({ text: 'Генерируем другой вариант…', icon: 'refresh-cw' }); setTimeout(() => run(fb), 300) }, () => { if (genId) s.toggleLike(genId); s.setToast({ text: 'Спасибо за оценку!', icon: 'thumbs-up' }) })
  const startOver = () => { setStep(1); setSeo(null); setPhotos([]); setType(''); setCategory(''); setSpecs([]); setWishes(''); setAnalyzed(false); setIdeaUses(0) }

  return (
    <div className="min-h-screen text-white font-['Onest'] relative overflow-hidden" style={GRID_BG}>
      <Glow />
      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 pt-24 pb-28 md:pb-20">
        <div className="mb-5 flex items-center justify-between gap-3"><PageBack /><ToolGuide toolId="tool-4" toolName={tool.name} onRestart={() => setStep(1)} /></div>
        <div className="text-center mb-7"><Badge icon={tool.icon}>{tool.name}</Badge></div>
        <Steps step={step} defs={STEP_DEF} />

        <div className="mt-10">
          {step === 1 && (
            <motion.div initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl">Создайте SEO-описание товара</h2><p className="text-white/50 text-sm mt-2 max-w-md mx-auto">AI изучит товар и напишет продающий текст с ключевыми словами для WB и Ozon</p></div>

              {/* фото товара — как в инфографике: дропзона → карточки */}
              {photos.length === 0 ? (
                <div data-guide="main" onClick={() => input.current?.click()} className="rounded-2xl border-2 border-dashed border-white/12 hover:border-[#F5C800]/50 transition-colors py-16 flex flex-col items-center text-center cursor-pointer">
                  <UploadCloud size={56} className="text-[#F5C800] mb-4" />
                  <p className="font-['Unbounded'] font-bold text-xl sm:text-2xl">Загрузите 3 фото товара</p>
                  <p className="text-white/55 text-[15px] mt-2">Разные ракурсы · JPG, PNG, WEBP · до 20 МБ</p>
                  <span className="mt-6 bg-[#F5C800] text-[#111] font-semibold text-[15px] px-7 py-3 rounded-xl">Выбрать файлы</span>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {photos.map((p, i) => (
                    <div key={i} className="rounded-2xl border border-white/[0.08] bg-[#242424] p-3">
                      <div className="relative aspect-square rounded-xl overflow-hidden bg-[#1c1c1c]">
                        <img src={p} alt={`фото ${i + 1}`} className="w-full h-full object-cover" />
                        <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#22C55E] flex items-center justify-center"><Check size={13} className="text-white" strokeWidth={3} /></div>
                      </div>
                      <ResetButton onClick={() => { setPhotos(photos.filter((_, idx) => idx !== i)); setAnalyzed(false) }} />
                    </div>
                  ))}
                  {photos.length < 3 && (
                    <button onClick={() => input.current?.click()} className="aspect-square rounded-2xl border-2 border-dashed border-white/12 hover:border-[#F5C800]/50 bg-[#242424] flex flex-col items-center justify-center gap-1.5 text-white/55 hover:text-white transition-colors">
                      <ImagePlus size={32} className="text-[#F5C800]/80" /><span className="font-['Unbounded'] font-semibold text-[13px] text-white/80">Ещё фото · {photos.length}/3</span>
                    </button>
                  )}
                </div>
              )}
              <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { const fs = Array.from(e.target.files || []); let pending = fs.length; const acc: string[] = []; if (!pending) return; fs.forEach((f) => fileToDataUrl(f, (u) => { acc.push(u); if (--pending === 0) addPhotos(acc) })); e.target.value = '' }} />

              {/* характеристики — сразу под фото, как просил заказчик: правка, удаление, добавление, AI-варианты */}
              {photos.length > 0 && analyzed && (
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-7">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-white/70">
                      {detecting ? <Loader2 size={15} className="text-[#F5C800] animate-spin" /> : <SlidersHorizontal size={15} className="text-[#F5C800]" />} Характеристики
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {specs.map((sp, i) => (
                      <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="group relative rounded-xl border border-white/[0.08] bg-[#242424] p-3 pr-9">
                        <button onClick={() => setSpecs((prev) => prev.filter((_, idx) => idx !== i))} title="Удалить характеристику" className="absolute top-2.5 right-2.5 w-6 h-6 rounded-md flex items-center justify-center text-white/30 hover:text-[#EF4444] hover:bg-white/[0.06] transition-colors"><X size={14} /></button>
                        <input value={sp.label} onChange={(e) => setSpecs((prev) => prev.map((x, idx) => idx === i ? { ...x, label: e.target.value } : x))} placeholder="Название характеристики" className="w-full bg-transparent text-[13.5px] font-semibold text-white/90 mb-2 outline-none placeholder:text-white/30 focus:text-white" />
                        <input value={sp.value} onChange={(e) => setSpecs((prev) => prev.map((x, idx) => idx === i ? { ...x, value: e.target.value } : x))}
                          onFocus={() => openSuggest(i)} onBlur={() => setTimeout(() => setSuggestIdx((cur) => cur === i ? null : cur), 180)}
                          placeholder="Значение — впишите или выберите вариант AI" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50 placeholder:text-white/30" />
                        {suggestIdx === i && (
                          <div className="mt-2 min-h-[26px]">
                            {suggestLoading && !suggestCache[sp.label.trim()] ? (
                              <span className="flex items-center gap-1.5 text-[12.5px] text-white/50"><Loader2 size={12} className="animate-spin text-[#F5C800]" /> AI подбирает варианты…</span>
                            ) : (suggestCache[sp.label.trim()] || []).length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Sparkles size={11} className="text-[#F5C800] shrink-0" />
                                {(suggestCache[sp.label.trim()] || []).map((v) => (
                                  <button key={v} type="button"
                                    onMouseDown={(e) => { e.preventDefault(); setSpecs((prev) => prev.map((x, idx) => idx === i ? { ...x, value: v } : x)); setSuggestIdx(null) }}
                                    className="px-3 py-1.5 rounded-full border border-[#F5C800]/35 bg-[#F5C800]/[0.08] text-[13px] text-[#F5C800] hover:bg-[#F5C800]/[0.18] transition-colors">
                                    {v}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    ))}
                  </div>
                  <button onClick={() => setSpecs((prev) => [...prev, { label: '', value: '' }])} className="mt-3 flex items-center gap-1.5 text-[14px] font-semibold text-[#F5C800] hover:underline"><Plus size={16} /> Добавить характеристику</button>
                  {specs.length === 0 && <p className="mt-1 text-[12px] text-white/35">Характеристик пока нет — добавьте свою или нажмите «Анализировать заново».</p>}
                </motion.div>
              )}

              {/* единый блок: статус анализа + категория/тип + пожелания (как в «Полной карточке») */}
              {photos.length > 0 && (
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-7 rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold mb-1">
                    {detecting ? <Loader2 size={15} className="text-[#F5C800] animate-spin" /> : !analyzed ? <span className="w-5 h-5 rounded-full bg-white/[0.06] border border-white/15 flex items-center justify-center"><Sparkles size={11} className="text-white/45" /></span> : <CheckCircle2 size={15} className="text-[#F5C800]" />}
                    {detecting ? 'ИИ анализирует фото…' : !analyzed ? 'Запустите анализ кнопкой ниже' : 'AI определил товар'}
                  </div>
                  <p className="text-[12px] text-white/40 mb-4">{!analyzed ? 'Анализ по фото определит тип и категорию.' : 'Проверьте и при необходимости поправьте.'}</p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div><label className="block text-[13px] font-semibold text-white/85 mb-1.5">Категория</label><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Категория'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50" /></div>
                    <div><label className="block text-[13px] font-semibold text-white/85 mb-1.5">Тип товара</label><input value={type} onChange={(e) => setType(e.target.value)} placeholder={detecting ? 'Определяем…' : 'Тип'} className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50" /></div>
                  </div>
                  <div className="mt-3">
                    <label className="block text-[13px] font-semibold text-white/85 mb-1.5">Пожелания и ключевые слова <span className="text-white/40 font-normal text-[12px]">(необязательно)</span></label>
                    <textarea value={wishes} onChange={(e) => setWishes(e.target.value.slice(0, 2000))} rows={3} placeholder="Например: платье для выпускного, подчёркивает талию, ключи: вечернее платье, в пол…" className="w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3.5 py-2.5 text-[15px] outline-none focus:border-[#F5C800]/50 resize-none placeholder:text-white/30" />
                    <div className="text-right text-[11px] text-white/30 mt-1">{wishes.length} / 2000</div>
                  </div>
                </motion.div>
              )}

              {photos.length > 0 && <SettingsGroup label="Язык описания"><LangPicker value={lang} onChange={setLang} /></SettingsGroup>}

              {/* кнопки: «Начать анализ» (по ширине) + «Далее» — появляются после загрузки фото */}
              {photos.length > 0 && (
              <div className="mt-6">
                <div className="flex gap-3">
                  <motion.button whileTap={{ scale: 0.97 }} disabled={detecting} onClick={detect}
                    className="flex-1 flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    style={analyzed ? { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.8)' } : { background: '#F5C800', color: '#111' }}>
                    {detecting ? <><Loader2 size={16} className="animate-spin" /> ИИ анализирует…</> : analyzed ? <><RotateCw size={16} /> Анализировать заново</> : <><Sparkles size={16} /> Начать анализ</>}
                  </motion.button>
                  <motion.button whileTap={{ scale: 0.97 }} disabled={!analyzed || detecting} onClick={() => run()}
                    className="flex items-center justify-center gap-2 font-['Unbounded'] font-bold text-sm px-6 py-3.5 rounded-xl transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    style={analyzed && !detecting ? { background: '#F5C800', color: '#111' } : { border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.5)' }}>
                    Далее{cost > 0 ? ` · ${cost} ★` : ''} <ArrowRight size={16} />
                  </motion.button>
                </div>
                <p className="text-[11px] text-white/35 mt-2">{!analyzed ? 'Анализ определит тип и категорию (бесплатно) — после него откроется «Далее».' : 'Можно переходить «Далее» — соберём SEO-описание.'}</p>
              </div>
              )}
            </motion.div>
          )}

          {step === 2 && seo && (
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}>
              <div className="text-center mb-7"><h2 className="font-['Unbounded'] font-bold text-2xl sm:text-3xl mt-4">SEO-описание готово</h2><p className="text-white/50 text-sm mt-2">Можно отредактировать прямо здесь и скопировать в карточку WB или Ozon</p></div>
              <div className="space-y-4">
                <SeoCard title="SEO Название товара" hint="Оптимизировано для поиска на маркетплейсах" value={title} onChange={setTitle} rows={2} limit={110} />
                <SeoCard title="Короткое описание" hint="Выводится в карточке над характеристиками" value={short} onChange={setShort} rows={3} limit={250} />
                <SeoCard title="Полное описание" hint="С преимуществами и ключевыми словами" value={full} onChange={setFull} rows={9} limit={2000}
                  action={<button onClick={aiIdea} disabled={idea} className="flex items-center gap-1.5 rounded-full border border-[#F5C800]/25 bg-[#F5C800]/10 hover:bg-[#F5C800]/[0.18] px-3 py-1.5 text-[12px] text-[#F5C800] disabled:opacity-50 transition-colors">{idea ? <Loader2 size={12} className="animate-spin" /> : <Lightbulb size={12} />} AI идея</button>} />
                <div className="flex justify-center"><button onClick={copyAll} className="flex items-center gap-2 rounded-xl border border-[#F5C800]/30 px-6 py-3 text-sm font-semibold text-[#F5C800] hover:bg-[#F5C800]/[0.06] transition-colors"><ClipboardCopy size={16} /> Скопировать всё</button></div>
              </div>
              <RateRow rate={fbFlow.rate} onLike={fbFlow.like} onDislike={fbFlow.dislike} label="Вам понравилось описание?" />
              <ResultActions onDownload={() => { const b = new Blob([`${title}\n\n${short}\n\n${full}`], { type: 'text/plain' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = 'airoom-описание.txt'; a.click(); URL.revokeObjectURL(u) }} downloadLabel="Скачать .txt" onShare={copyAll} onRetry={startOver} retryLabel="Новый товар" />
            </motion.div>
          )}
        </div>
      </div>
      <GenOverlay loading={loader.loading} title={loader.title} msg={loader.msg} progress={loader.progress} />
      <FeedbackModal open={fbFlow.open} onClose={fbFlow.close} onSubmit={fbFlow.submit} />
      <StudioToast />
    </div>
  )
}
