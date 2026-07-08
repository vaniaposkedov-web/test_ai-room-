import { useState, useRef, useEffect, useMemo } from 'react'
import { RotateCcw, Wand2, Eye, FileText, Star, Image as ImageIcon, CloudUpload, CloudDownload, Loader2, Plug, Check, ChevronLeft, ChevronRight, ChevronDown, Braces, ArrowRight, Coins, Gauge, BookOpen, Copy, TextSelect, ClipboardPaste } from 'lucide-react'
import { SectionTitle, Field, input, Pill, Card } from '../ui'
import { TOOLS, type ToolDef, defaultCost as defCost, TOOL_STAGES, DEFAULT_REF_ANALYSIS, analysisPromptDefault } from '@/workspace/tools'
import { modelsForKind, ZVENO_MODELS } from '../models'
import { TOOL_SURFACE, stageById, type PromptSurface } from '../stages'
import { adminZveno, adminErrors, type ZvenoSummary } from '../api'
import type { ServerConfig } from '@/lib/config'
import { fetchAdminConfig, saveAdminConfig } from '@/lib/config'
import { SYSTEM_DETAILED, SYSTEM_CARD, SYSTEM_MODEL_SPECS, SYSTEM_BG_SPECS } from '@/lib/ai'
import { type AISettings, configPayload } from '@/workspace/settings'

/* цена модели (₽/1k токенов) и контекст — из живого прайса провайдера */
type PriceInfo = { in: number | null; out: number | null; ctx: number | null }
const modelLabel = (id: string) => ZVENO_MODELS.find((m) => m.id === id)?.label || id

/* Справочник плейсхолдеров: [что подставится, откуда берётся] — язык простой, читает админ */
const PH_DESC: Record<string, [string, string]> = {
  type: ['Тип товара, например «крем для рук»', 'определяет анализ фото; пользователь может поправить в поле «Тип товара»'],
  category: ['Категория товара, например «косметика»', 'определяет анализ фото; поле «Категория»'],
  specs: ['Все характеристики одной строкой: «Цвет: бежевый, Форма: овальная, …»', 'собирается из карточек шага «Характеристики»'],
  advantages: ['Преимущества товара через точку с запятой', 'блок «О чём рассказать»'],
  text: ['Текст, который пользователь ввёл сам (описание сцены или задания)', 'главное поле ввода инструмента'],
  format: ['Формат кадра словами, например «9:16 — строго вертикальный кадр»', 'селектор «Формат кадра»'],
  ref: ['Готовое описание стиля референса (пусто, если референс не загружен)', 'создаётся промтом «Анализ референса» автоматически'],
}
/* плейсхолдеры, реально используемые в шаблоне конкретного инструмента */
const usedPlaceholders = (tpl: string): string[] =>
  [...new Set((tpl.match(/\{(\w+)\}/g) || []).map((m) => m.slice(1, -1)))].filter((k) => PH_DESC[k])

/* Поле промта с мини-кнопками: Копировать / Выделить всё / Вставить из буфера.
   «Вставить» ЗАМЕНЯЕТ всё содержимое поля текстом из буфера (удобно переносить промты из документа). */
function PromptArea({ value, onChange, rows = 4 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [flash, setFlash] = useState<'copy' | 'paste' | 'fail' | null>(null)
  const blink = (k: 'copy' | 'paste' | 'fail') => { setFlash(k); setTimeout(() => setFlash(null), 1400) }
  const copy = () => { navigator.clipboard?.writeText(value || ''); blink('copy') }
  const selectAll = () => { ref.current?.focus(); ref.current?.select() }
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText()
      if (t) { onChange(t); blink('paste') }
    } catch { blink('fail') } // браузер не дал доступ к буферу — вставьте вручную (Ctrl+V)
  }
  const btn = 'flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[10.5px] text-white/50 hover:text-white hover:border-white/25 transition-colors'
  return (
    <div>
      <div className="flex items-center justify-end gap-1.5 mb-1">
        {flash === 'fail' && <span className="mr-auto text-[10.5px] text-[#F5C800]">Браузер не дал доступ к буферу — вставьте вручную (Ctrl+V)</span>}
        <button type="button" onClick={copy} className={btn} title="Скопировать всё содержимое поля">{flash === 'copy' ? <Check size={11} className="text-[#22C55E]" /> : <Copy size={11} />} Копировать</button>
        <button type="button" onClick={selectAll} className={btn} title="Выделить весь текст в поле"><TextSelect size={11} /> Выделить всё</button>
        <button type="button" onClick={paste} className={btn} title="Заменить содержимое поля текстом из буфера обмена">{flash === 'paste' ? <Check size={11} className="text-[#22C55E]" /> : <ClipboardPaste size={11} />} Вставить</button>
      </div>
      <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} className={`${input} resize-y leading-relaxed text-[13px]`} />
    </div>
  )
}

/* таблица «{плейсхолдер} → что подставится» — единый вид, как у «Полной карточки товара» */
function PHRows({ rows }: { rows: [string, string][] }) {
  return (
    <div className="rounded-lg border border-white/10 overflow-hidden">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[110px_1fr] gap-2 px-3 py-1.5 border-b border-white/[0.06] last:border-0">
          <span className="font-mono text-[#F5C800]">{k}</span><span className="text-white/65">{v}</span>
        </div>
      ))}
    </div>
  )
}

/* ── Индивидуальные инструкции по каждому этапу: что этап делает, что писать в промте и чего нельзя.
   Блок «Инструкция» собирает из них список ровно под этапы активного инструмента. ── */
type StageGuide = { title: string; what: string; dos: string[]; donts: string[] }
const STAGE_GUIDE: Record<string, StageGuide> = {
  detect: {
    title: 'Определение товара',
    what: 'Vision-модель получает фото и возвращает строгий JSON: категория, тип и базовые характеристики. Заполняет поля «Категория / Тип» на первом шаге.',
    dos: [
      'Уточняйте критерии распознавания: что считать типом («худи», а не «одежда»), какие характеристики смотреть — материал, цвет, форма',
      'Задайте язык и краткость значений (1–3 слова)',
      'Добавьте правило неуверенности: «не уверен — пиши ближайшее общее название, не выдумывай»',
    ],
    donts: [
      'Не менять ключи и структуру JSON-ответа — поля пользователя останутся пустыми',
      'Не просить то, чего нет на фото: бренд, цену, размеры, состав',
      'Не описывать требования к будущей картинке — этот этап ничего не рисует',
    ],
  },
  detail: {
    title: 'Подробные характеристики',
    what: 'Разбирает товар по всем загруженным фото и возвращает JSON: пары «параметр: значение» + преимущества. Это содержимое шага «Характеристики».',
    dos: [
      'Перечислите желаемые параметры: форма, материал, цвет, фактура, назначение, особенности',
      'Ограничьте количество (6–10) и длину значений (1–3 слова) — карточки должны читаться',
      'Тон — нейтральные факты, без рекламы: продающий текст делает этап SEO',
    ],
    donts: [
      'Не ломать структуру JSON (specs / advantages)',
      'Не просить маркетинговых формулировок и оценок («лучший», «премиальный»)',
      'Не дублировать сюда запреты генерации картинок — они сюда не относятся',
    ],
  },
  card: {
    title: 'Товар + сверка фото',
    what: 'Проверяет комплект фото (спереди / сзади / доп. ракурсы): один ли это товар и совпадают ли заявленные ракурсы. Параллельно возвращает категорию, тип и характеристики.',
    dos: [
      'Задайте критерии «тот же товар»: цвет, форма, принт, фурнитура',
      'Сформулируйте, что писать в замечании при несовпадении — коротко и понятно пользователю',
      'Укажите, сколько характеристик извлекать и на каком языке',
    ],
    donts: [
      'Не менять поля ответа (same / note / checks / category / type / specs)',
      'Не отклонять из-за фона или света — ракурсы снимают в разных условиях',
      'Не просить оценивать качество фото — это сверка, а не модерация',
    ],
  },
  seo: {
    title: 'SEO-тексты',
    what: 'Текстовая модель получает категорию, тип, характеристики и преимущества → возвращает название, короткое (до 250 символов) и полное описание.',
    dos: [
      'Задайте тон бренда: деловой, дружелюбный, премиальный',
      'Пропишите ограничения: длина заголовка, стоп-слова, «без CAPS, эмодзи и !!!»',
      'Просите вплетать характеристики в текст естественно, а не перечислением',
    ],
    donts: [
      'Не менять состав полей ответа (title / short / full)',
      'Не просить фактов, которых нет во входных данных: цена, скидки, страна, сертификаты',
      'Не упоминать изображения — текст живёт отдельно от картинок',
    ],
  },
  idea: {
    title: 'AI-идея — перегенерация описания',
    what: 'Кнопка «AI-идея»: переписывает полное описание другим стилем. Факты и характеристики сохраняются, меняется подача.',
    dos: [
      'Опишите, чем новый вариант должен отличаться: структура, ритм, первый абзац',
      'Задайте 2–3 стиля, между которыми чередоваться при повторных нажатиях',
      'Держите длину близкой к исходному описанию',
    ],
    donts: [
      'Не менять факты и характеристики товара',
      'Не выдавать несколько вариантов списком — только один готовый текст',
      'Не добавлять новые поля или пояснения вокруг текста',
    ],
  },
  info: {
    title: 'Текст инфографики',
    what: 'Возвращает 4 коротких преимущества — они ложатся плашками на итоговую картинку.',
    dos: [
      'Длина пункта 2–4 слова — длиннее не влезет в плашку',
      'Формулируйте как выгоду: «Дышащая ткань», а не «Ткань»',
      'Запретите повторы и пустые слова («качественный», «лучший»)',
    ],
    donts: [
      'Не увеличивать количество пунктов — макет рассчитан на 4',
      'Не использовать цифры и факты, которых нет в характеристиках',
      'Не ломать JSON-формат ответа',
    ],
  },
  modelspecs: {
    title: 'Характеристики товара (фотомодель)',
    what: 'Разбирает фото изделия и возвращает JSON-характеристики (материал, цвет, крой…). Пользователь правит их на шаге 2 — они уйдут в промт примерки через {specs}.',
    dos: [
      'Перечислите параметры, важные для посадки: материал, цвет, крой, длина, рукава, застёжки',
      'Ограничьте количество (5–8) и длину значений (1–3 слова)',
      'Только видимые факты — что нельзя определить по фото, пусть остаётся пустым',
    ],
    donts: [
      'Не ломать структуру JSON (specs)',
      'Не просить размерную сетку или состав ткани в процентах — их не видно на фото',
      'Не описывать человека — этот этап смотрит только на товар',
    ],
  },
  'gen-tryon': {
    title: 'Промт примерки (фотомодель)',
    what: 'Один запрос: шаблон промта + Photo 1 (человек) + Photo 2 (товар). Дефолтный промт построен на «локах»: Photo 1 — только лицо/поза/фон, Photo 2 — единственный источник дизайна и цвета изделия, геометрию задаёт блок PARAMETERS ({specs}).',
    dos: [
      'Правьте формулировки правил (что сохранять с Photo 1, как переносить дизайн с Photo 2) — структура секций-«локов» работает лучше сплошного текста',
      'Держите блок PARAMETERS с {type}, {category}, {specs} — геометрия изделия берётся из характеристик шага 2',
      'Запреты пишите явно и абсолютно: «NEVER», «ONLY from Photo 2» — image-модели слушают жёсткие формулировки',
      'Оставьте {format} в конце — соотношение сторон подставляет система',
    ],
    donts: [
      'Не убирать секции PHOTO 1 LOCK / PHOTO 2 LOCK / COLOR LOCK — без них модель тянет одежду и цвета с фото человека',
      'Не прописывать конкретные цвета и фасоны в шаблоне — они приходят из Photo 2 и {specs}',
      'Не удалять и не переименовывать плейсхолдеры {type}, {category}, {specs}, {format}',
      'Не просить менять внешность, позу или фон человека — меняется только одежда',
    ],
  },
  refanalysis: {
    title: 'Анализ референса — стиль текстом',
    what: 'Смотрит референс и возвращает плотное текстовое описание стиля: свет, палитра, композиция, настроение. Текст вставляется в промт генерации; само фото референса дальше НЕ уходит.',
    dos: [
      'Перечислите, что извлекать: свет, фон, палитра, ракурс, настроение, обработка',
      'Просите один плотный абзац, готовый к вставке в промт',
      'Предусмотрите случай «референса нет»: вернуть нейтральное описание или пусто',
    ],
    donts: [
      'Не просить копировать товар с референса — модель генерации референс не увидит',
      'Не выдавать списки, JSON или пояснения — текст уходит в промт как есть',
      'Не описывать сам товар — только стиль оформления',
    ],
  },
  bgspecs: {
    title: 'Характеристики товара (свой фон)',
    what: 'Разбирает фото товара (и фон) и возвращает JSON-характеристики: тип, материал, цвет, форма, размер. Пользователь правит их на шаге 2 — они уйдут в промт размещения через {specs} и подскажут генерации масштаб.',
    dos: [
      'Перечислите параметры, важные для размещения: тип, материал, цвет, форма, реальный размер',
      'Ограничьте количество (5–8) и длину значений (1–3 слова)',
      'Только видимые факты — что нельзя определить по фото, пусть остаётся пустым',
    ],
    donts: [
      'Не ломать структуру JSON (specs)',
      'Не просить описывать фон — этот этап про товар, сцену разбирает промт «Анализ»',
      'Не добавлять маркетинговых оценок — только факты',
    ],
  },
  'refprompt-bg': {
    title: 'Промт «Анализ» — ваш фон → промт размещения',
    what: 'Запрос №1: модель получает фото ФОНА пользователя → возвращает ГОТОВЫЙ промт генерации с точной реконструкцией сцены и командой поставить в неё товар. Запрос №2: этот промт + фото ТОВАРА → результат. Фото фона в генерацию не уходит — сцена воссоздаётся по текстовому описанию.',
    dos: [
      'Требуйте исчерпывающую реконструкцию сцены: поверхности, материалы, палитра, свет, ракурс камеры, реквизит',
      'Велите не трогать товар с Photo 1: форма, цвет, материал, логотипы остаются как есть',
      'Требуйте перспективно-корректное размещение: масштаб по {specs}, контактные тени и отражения под свет сцены',
      'Велите сохранить плейсхолдеры {type}, {category}, {specs}, {format} как есть — система подставит данные',
    ],
    donts: [
      'Не велите «придумать похожий фон» — задача воссоздать ИМЕННО сцену пользователя',
      'Не разрешайте менять или перерисовывать сам товар',
      'Не выдавать списки, JSON или несколько вариантов — ответ уходит в генерацию как есть',
      'Не удалять и не переименовывать плейсхолдеры',
    ],
  },
  'refprompt-logo': {
    title: 'Промт «Анализ» — референсы → промт логотипа',
    what: 'Запрос №1: модель получает референсы логотипов (обязательны, от 1 до 4) → возвращает ГОТОВЫЙ промт генерации в их визуальном языке для бренда пользователя. Запрос №2: этот промт без изображений — логотип рисуется с нуля. Резервного шаблона нет — без референса генерация не запускается.',
    dos: [
      'Опишите, что извлекать из референсов: тип знака (леттермарк/эмблема/абстракция), геометрия, толщина линий, типографика, композиция',
      'Требуйте НОВЫЙ уникальный знак в этом языке — не копию референса и не его название',
      'Жёсткое текст-правило: на логотипе только «{brand}», написан правильно и читаемо',
      'Велите сохранить плейсхолдеры {brand}, {type}, {colors}, {format} как есть — система подставит данные',
    ],
    donts: [
      'Не разрешайте фотореализм и мокапы — только чистая векторная эстетика',
      'Не задавайте свои цвета в промте — они приходят строкой {colors} по ролям (фон/логотип/дополнительный)',
      'Не выдавать списки, JSON или несколько вариантов — ответ уходит в генерацию как есть',
      'Не удалять и не переименовывать плейсхолдеры',
    ],
  },
  refprompt: {
    title: 'Промт «Анализ» — создаёт итоговый промт генерации',
    what: 'Запрос №1: модель получает референс (если загружен) и данные товара → возвращает ГОТОВЫЙ промт генерации. Запрос №2: этот промт + фото товара → картинка. Отдельного шаблона генерации у инструмента нет — качество финала задаётся именно здесь.',
    dos: [
      'Требуйте один цельный промт без пояснений, приветствий и «вот варианты»',
      'Опишите, что забирать с референса: композиция, палитра, плашки, типографика, свет',
      'Предусмотрите случай «референса нет» — пусть модель предложит современный чистый стиль сама',
      'Велите сохранить плейсхолдеры {type}, {category}, {specs} и др. как есть — система подставит данные (DATA-блок)',
    ],
    donts: [
      'Не просить несколько вариантов промта — в генерацию уйдёт мусор',
      'Не задавать жёстко свои цвета и фон, если стиль должен браться с референса',
      'Не удалять и не переименовывать плейсхолдеры',
      'Не ограничивать длину итогового промта — подробный промт рисует лучше',
    ],
  },
  'gen-image': {
    title: 'Промт генерации изображения',
    what: 'Финальное задание художнику: что нарисовать, в каком стиле, что запрещено. Уходит вместе с фото пользователя (Photo 1…).',
    dos: [
      'Конкретика кадра: объект, фон, свет, ракурс, материалы поверхностей',
      'Запреты формулируйте явно: «без людей», «без надписей», «не менять форму и цвет товара»',
      'Используйте плейсхолдеры из блока выше ({format}, {ref}, {text}…) — система подставит данные',
    ],
    donts: [
      'Не прописывать соотношение сторон цифрами — его подставляет {format} из селектора',
      'Не просить мелкий текст на картинке — модели плохо рисуют мелкие шрифты',
      'Не ссылаться на референс, если в этом инструменте его нет',
    ],
  },
  'gen-video': {
    title: 'Промт видео',
    what: 'Фото товара становится первым кадром; промт описывает, что происходит дальше (5 или 10 секунд).',
    dos: [
      'Одно простое движение: «медленный облёт», «плавный наезд», «вращение товара»',
      'Опишите свет и настроение сцены',
      'Пишите коротко — видео-модели теряются в длинных промтах',
    ],
    donts: [
      'Без резких смен сцен и монтажа — клип короткий',
      'Не менять сам товар: форму, цвет, логотип',
      'Не прописывать длительность и формат — они задаются кнопками',
    ],
  },
}

function ModelSelect({ kind, value, fallback, onChange }: { kind: 'vision' | 'text' | 'image' | 'video'; value: string; fallback: string; onChange: (v: string) => void }) {
  const opts = modelsForKind(kind)
  const known = opts.some((o) => o.id === value)
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
      <option value="">По умолчанию — {fallback}</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{o.label} · {o.id}</option>)}
      {value && !known && <option value={value}>{value} (своя)</option>}
    </select>
  )
}

/* Нумерованный этап процесса внутри карточки инструмента */
function StageBlock({ n, title, desc, badge, children }: { n: number; title: string; desc?: string; badge?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative pl-10 pb-5 last:pb-0">
      <span className="absolute left-0 top-0 w-7 h-7 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/35 text-[#F5C800] text-[12px] font-bold flex items-center justify-center">{n}</span>
      <span className="absolute left-[13px] top-7 bottom-0 w-px bg-white/[0.07]" />
      <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-[13.5px]">{title}</span>{badge}</div>
      {desc && <p className="text-[12px] text-white/40 mt-0.5 mb-2.5">{desc}</p>}
      <div className="space-y-2.5">{children}</div>
    </div>
  )
}

/* Поле ввода звёзд: буфер-строка → плавный ввод (можно очистить, без скачков на 0),
   целое число фиксируется при потере фокуса или Enter. */
function StarInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [buf, setBuf] = useState(String(value))
  useEffect(() => { setBuf(String(value)) }, [value])
  const commit = () => { const n = Math.max(0, Math.min(100000, Math.round(Number(buf) || 0))); onCommit(n); setBuf(String(n)) }
  return (
    <input type="text" inputMode="numeric" value={buf}
      onChange={(e) => setBuf(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      className={`${input} !w-24 text-center font-bold`} />
  )
}

export default function PromptsSection({ settings, setSettings }: { settings: AISettings; setSettings: (s: AISettings) => void }) {
  const [active, setActive] = useState('tool-1')
  const [busy, setBusy] = useState<'push' | 'pull' | null>(null)
  const [syncMsg, setSyncMsg] = useState('')
  const [devOpen, setDevOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)

  /* себестоимость нейросети: живой баланс провайдера + расход по моделям + прайс (₽/1k) */
  const [zveno, setZveno] = useState<ZvenoSummary | null>(null)
  const [zvLoading, setZvLoading] = useState(false)
  const [zvErr, setZvErr] = useState('')
  const loadZveno = async () => {
    if (!settings.serverToken) return
    setZvLoading(true); setZvErr('')
    try { setZveno(await adminZveno(settings.serverToken)) } catch (e) { setZvErr((e as Error).message) }
    finally { setZvLoading(false) }
  }
  useEffect(() => { loadZveno() }, [settings.serverToken]) // eslint-disable-line react-hooks/exhaustive-deps
  const priceMap = useMemo(() => new Map<string, PriceInfo>((zveno?.pricing ?? []).map((p) => [p.id, { in: p.in, out: p.out, ctx: p.ctx }])), [zveno])

  /* прокрутка ленты вкладок: стрелки + колесо мыши (на десктопе горизонтальной полосы нет) */
  const tabsRef = useRef<HTMLDivElement>(null)
  const [arrows, setArrows] = useState({ left: false, right: false })
  const updateArrows = () => {
    const el = tabsRef.current
    if (!el) return
    setArrows({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }
  useEffect(() => {
    const el = tabsRef.current
    if (!el) return
    updateArrows()
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return // горизонтальный жест — не мешаем
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(updateArrows)
    ro.observe(el)
    return () => { el.removeEventListener('wheel', onWheel); ro.disconnect() }
  }, [])
  const scrollTabs = (dir: number) => tabsRef.current?.scrollBy({ left: dir * Math.max(220, (tabsRef.current.clientWidth || 400) * 0.7), behavior: 'smooth' })
  const set = (patch: Partial<AISettings>) => setSettings({ ...settings, ...patch })
  const setStage = (id: string, p: Partial<{ model: string; prompt: string }>) => {
    const cur = settings.stages[id] ?? { model: '', prompt: '', cost: 0 }
    set({ stages: { ...settings.stages, [id]: { ...cur, ...p } } })
  }
  /* этапы списания инструмента (с учётом правок админа из settings.stageCost) */
  const billStages = (t: ToolDef) => TOOL_STAGES[t.id] ?? [{ id: 'generate', label: t.kind === 'image' ? 'Генерация' : 'Генерация текста', cost: defCost(t.id, t.kind) }]
  const billCostOf = (t: ToolDef, stageId: string, fallback: number) => {
    const v = settings.stageCost[`${t.id}:${stageId}`]
    return typeof v === 'number' && v >= 0 ? v : fallback
  }
  const billTotal = (t: ToolDef) => billStages(t).reduce((a, st) => a + billCostOf(t, st.id, st.cost), 0)
  /* ── маркеры на вкладках инструментов ──
     жёлтая точка = локальные правки ОТЛИЧАЮТСЯ от опубликованного серверного конфига
     (гаснет сразу после «Опубликовать»/«Загрузить»); красная = у инструмента есть
     ошибки за последние 24 часа (журнал «Ошибки»). */
  const [srvCfg, setSrvCfg] = useState<ServerConfig | null>(null)
  const [errTools, setErrTools] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!settings.serverToken) return
    fetchAdminConfig(settings.serverToken).then(setSrvCfg).catch(() => {})
    adminErrors(settings.serverToken).then((r) => {
      const dayAgo = Date.now() - 24 * 3600 * 1000
      setErrTools(new Set(r.errors.filter((e) => e.created_at > dayAgo && /^tool-/.test(e.scope)).map((e) => e.scope)))
    }).catch(() => {})
  }, [settings.serverToken]) // eslint-disable-line react-hooks/exhaustive-deps

  const norm = (v: unknown) => (v == null ? '' : String(v).trim())
  /* есть ли у инструмента НЕопубликованные правки (сравнение с серверным снапшотом) */
  const hasUnpublished = (t: ToolDef): boolean => {
    if (!srvCfg) return false
    const sp = srvCfg.promptOverrides ?? {}, ss = srvCfg.systemOverrides ?? {}, sm = srvCfg.toolModels ?? {}
    const sc = srvCfg.toolCost ?? {}, sst = srvCfg.stageCost ?? {}, sstg = srvCfg.stages ?? {}
    if (norm(settings.promptOverrides[t.id]) !== norm(sp[t.id])) return true
    if (norm(settings.promptOverrides[`${t.id}:refanalysis`]) !== norm(sp[`${t.id}:refanalysis`])) return true
    if (norm(settings.systemOverrides[t.id]) !== norm(ss[t.id])) return true
    if (norm(settings.toolModels[t.id]) !== norm(sm[t.id])) return true
    if (norm(settings.toolCost[t.id]) !== norm(sc[t.id])) return true
    const costKeys = new Set([...Object.keys(settings.stageCost), ...Object.keys(sst)].filter((k) => k.startsWith(`${t.id}:`)))
    for (const k of costKeys) if (norm(settings.stageCost[k]) !== norm(sst[k])) return true
    const surf = TOOL_SURFACE[t.id]
    const stageIds = [...(surf?.stages ?? []), ...(surf?.refAnalysis ? ['refanalysis'] : [])]
    for (const sid of stageIds) {
      const loc = settings.stages[sid] ?? { model: '', prompt: '' }
      const sv = sstg[sid] ?? {}
      if (norm(loc.model) !== norm(sv.model) || norm(loc.prompt) !== norm(sv.prompt)) return true
    }
    return false
  }

  /* публикация конфига на сервер — применяется ко ВСЕМ пользователям */
  const push = async () => {
    setBusy('push'); setSyncMsg('')
    try {
      const payload = configPayload(settings)
      await saveAdminConfig(settings.serverToken, payload)
      setSrvCfg(payload) // сервер теперь совпадает с локальным — жёлтые точки гаснут
      setSyncMsg('Опубликовано: настройки действуют для всех пользователей')
    } catch (e) { setSyncMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(null) }
  }
  const pull = async () => {
    setBusy('pull'); setSyncMsg('')
    try {
      const cfg = await fetchAdminConfig(settings.serverToken)
      setSrvCfg(cfg) // свежий серверный снапшот — точки пересчитаются
      set({
        promptOverrides: cfg.promptOverrides ?? {}, systemOverrides: cfg.systemOverrides ?? {},
        toolModels: cfg.toolModels ?? {}, toolCost: cfg.toolCost ?? {}, stageCost: cfg.stageCost ?? {},
        stages: Object.fromEntries(Object.entries(cfg.stages ?? {}).map(([k, v]) => [k, { model: v.model ?? '', prompt: v.prompt ?? '', cost: 0 }])),
        models: { vision: cfg.models?.vision ?? '', text: cfg.models?.text ?? '', image: cfg.models?.image ?? '' },
        maxTokens: typeof cfg.maxTokens === 'number' && cfg.maxTokens > 0 ? cfg.maxTokens : 4000,
        plans: Array.isArray(cfg.plans) && cfg.plans.length ? cfg.plans : settings.plans,
      })
      setSyncMsg('Загружено с сервера')
    } catch (e) { setSyncMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  const renderToolBody = (t: ToolDef) => {
    const surface: PromptSurface = TOOL_SURFACE[t.id] ?? { stages: ['detect'], gen: t.kind === 'image' ? 'image' : 'text' }
    // tool-5 — настоящая видеогенерация (Zveno /v1/videos): свой список моделей, дефолт — последний Kling
    const genKind = t.id === 'tool-5' ? 'video' : t.kind === 'image' ? 'image' : 'text'
    const fallbackModel = t.id === 'tool-5'
      ? 'kwaivgi/kling-v3.0-std'
      : t.kind === 'image' ? (settings.models.image || 'google/gemini-3.1-flash-image-preview') : (settings.models.text || 'mistralai/mistral-small-3.2-24b-instruct')
    const steps = surface.stages.length + (surface.gen === 'none' ? 0 : 1)

    return (
      <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-5">
        {/* заголовок активной категории */}
        <div className="flex items-center gap-3 flex-wrap pb-4 mb-5 border-b border-white/[0.06]">
          <t.icon size={18} className="text-[#F5C800] shrink-0" />
          <span className="font-['Unbounded'] font-bold text-[15px]">{t.name}</span>
          <Pill tone={t.kind === 'image' ? 'yellow' : 'neutral'}>{t.kind === 'image' ? 'изображение' : 'текст'}</Pill>
          <Pill tone="neutral">{steps} этап{steps === 1 ? '' : steps < 5 ? 'а' : 'ов'}</Pill>
          <Pill tone="green"><Star size={10} /> {billTotal(t)} ★</Pill>
          {hasUnpublished(t) && <Pill tone="yellow">не опубликовано</Pill>}
          {errTools.has(t.id) && <Pill tone="red">ошибки за 24 ч</Pill>}
        </div>
        <div>
            {(() => {
              let n = 0

              /* один подготовительный этап-промпт по ключу */
              const renderStage = (sid: string) => {
                if (sid === 'card') return (
                  <StageBlock key="card" n={++n} title="Анализ: товар + сверка фото"
                    badge={<><Pill tone="yellow"><Eye size={10} /> vision</Pill><Pill tone="neutral">сверка</Pill></>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['card']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('card', { model: v })} /></Field>
                    <Field label="Промт «Товар + сверка ракурсов»"><PromptArea value={settings.stages['card']?.prompt ?? SYSTEM_CARD} onChange={(v) => setStage('card', { prompt: v })} rows={6} /></Field>
                  </StageBlock>
                )
                if (sid === 'bgspecs') return (
                  <StageBlock key="bgspecs" n={++n} title="Анализ: характеристики товара"
                    badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['bgspecs']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('bgspecs', { model: v })} /></Field>
                    <Field label="Промт «Характеристики товара»"><PromptArea value={settings.stages['bgspecs']?.prompt || SYSTEM_BG_SPECS} onChange={(v) => setStage('bgspecs', { prompt: v })} rows={5} /></Field>
                  </StageBlock>
                )
                if (sid === 'modelspecs') return (
                  <StageBlock key="modelspecs" n={++n} title="Анализ: характеристики товара"
                    badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['modelspecs']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('modelspecs', { model: v })} /></Field>
                    <Field label="Промт «Характеристики товара»"><PromptArea value={settings.stages['modelspecs']?.prompt || SYSTEM_MODEL_SPECS} onChange={(v) => setStage('modelspecs', { prompt: v })} rows={5} /></Field>
                  </StageBlock>
                )
                if (sid === 'detect') return (
                  <StageBlock key="detect" n={++n} title="Анализ"
                    badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                    <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['detect']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('detect', { model: v })} /></Field>
                    <Field label="Промт «Анализ»"><PromptArea value={settings.stages['detect']?.prompt ?? (stageById('detect')?.defaultPrompt ?? '')} onChange={(v) => setStage('detect', { prompt: v })} rows={4} /></Field>
                  </StageBlock>
                )
                if (sid === 'detail') {
                  const isInfo = t.id === 'tool-1' // у Инфографики этап объединяет характеристики и текст карточки
                  return (
                    <StageBlock key="detail" n={++n} title={isInfo ? 'Характеристики + О чём рассказать' : 'Анализ: характеристики'}
                      badge={<Pill tone="yellow"><Eye size={10} /> vision</Pill>}>
                      <Field label="Модель нейросети"><ModelSelect kind="vision" value={settings.stages['detail']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('detail', { model: v })} /></Field>
                      <Field label={isInfo ? 'Промт «Характеристики + текст карточки»' : 'Промт «Характеристики»'}><PromptArea value={settings.stages['detail']?.prompt ?? SYSTEM_DETAILED} onChange={(v) => setStage('detail', { prompt: v })} rows={5} /></Field>
                    </StageBlock>
                  )
                }
                // общий этап (seo/idea/info)
                const st = stageById(sid); if (!st) return null
                const cfg = settings.stages[sid] ?? { model: '', prompt: '', cost: 0 }
                return (
                  <StageBlock key={sid} n={++n} title={st.step}
                    badge={<><Pill tone={st.kind === 'vision' ? 'yellow' : 'neutral'}>{st.kind === 'vision' ? <><Eye size={10} /> vision</> : <><FileText size={10} /> текст</>}</Pill><Pill tone="neutral">общий этап</Pill></>}>
                    <Field label="Модель нейросети этапа"><ModelSelect kind={st.kind} value={cfg.model} fallback={st.defaultModel} onChange={(v) => setStage(sid, { model: v })} /></Field>
                    <Field label="Промпт этапа"><PromptArea value={cfg.prompt ?? st.defaultPrompt} onChange={(v) => setStage(sid, { prompt: v })} rows={4} /></Field>
                  </StageBlock>
                )
              }

              const genDesc = surface.promptFromAnalysis
                ? undefined
                : t.id === 'tool-3'
                  ? 'Один запрос: шаблон промта + Photo 1 (фото модели) + Photo 2 (фото товара). Геометрию изделия задают характеристики {specs}, дизайн и цвет — Photo 2.'
                  : surface.gen === 'video'
                  ? 'Отправляет собранный промпт и фото в видеомодель (Zveno /v1/videos). Модель выбирает сервер.'
                  : surface.gen === 'text'
                    ? 'Финальный этап: собирает данные предыдущих этапов и пишет текст.'
                    : surface.refAnalysis
                      ? 'Два запроса: сначала референс уходит с промтом «Анализ» (vision возвращает описание стиля), затем генерация идёт с фото товара БЕЗ референса — описание подмешивается текстом.'
                      : surface.directRefs
                        ? 'Один этап: промпт собирается из шаблона; загруженные пользователем референсы уходят в модель прямыми изображениями.'
                        : 'Единственный этап: генерация изображения по шаблону промпта.'

              return (
                <>
                  {surface.stages.map(renderStage)}

                  {surface.gen !== 'none' && (
                    <StageBlock n={++n} title={surface.gen === 'video' ? 'Генерация видео' : surface.gen === 'text' ? 'Генерация текста' : 'Генерация изображения'}
                      desc={genDesc}
                      badge={<Pill tone="yellow">{surface.gen === 'text' ? <><FileText size={10} /> текст</> : <><ImageIcon size={10} /> {surface.gen === 'video' ? 'video' : 'image'}</>}</Pill>}>
                      {surface.promptFromAnalysis ? (
                        <>
                          <Field label="Модель анализа (запрос №1)"><ModelSelect kind="vision" value={settings.stages['refanalysis']?.model || ''} fallback="google/gemini-2.5-flash-lite" onChange={(v) => setStage('refanalysis', { model: v })} /></Field>
                          <Field label="Промт «Анализ»"><PromptArea value={settings.promptOverrides[`${t.id}:refanalysis`] ?? analysisPromptDefault(t.id)} onChange={(v) => set({ promptOverrides: { ...settings.promptOverrides, [`${t.id}:refanalysis`]: v } })} rows={10} /></Field>
                          <Field label="Модель генерации (запрос №2)"><ModelSelect kind={genKind} value={settings.toolModels[t.id] || ''} fallback={fallbackModel} onChange={(v) => set({ toolModels: { ...settings.toolModels, [t.id]: v } })} /></Field>
                          {surface.templateFallback && (
                            <Field label="Шаблон промпта генерации (если референса нет)"><PromptArea value={settings.promptOverrides[t.id] ?? t.defaultTemplate} onChange={(v) => set({ promptOverrides: { ...settings.promptOverrides, [t.id]: v } })} rows={4} /></Field>
                          )}
                        </>
                      ) : (
                        <>
                          <Field label="Модель нейросети генерации"><ModelSelect kind={genKind} value={settings.toolModels[t.id] || ''} fallback={fallbackModel} onChange={(v) => set({ toolModels: { ...settings.toolModels, [t.id]: v } })} /></Field>
                          {surface.gen === 'text' && (
                            <Field label="System — роль модели"><PromptArea value={settings.systemOverrides[t.id] ?? t.defaultSystem ?? ''} onChange={(v) => set({ systemOverrides: { ...settings.systemOverrides, [t.id]: v } })} rows={2} /></Field>
                          )}
                          <Field label="Шаблон промпта генерации"><PromptArea value={settings.promptOverrides[t.id] ?? t.defaultTemplate} onChange={(v) => set({ promptOverrides: { ...settings.promptOverrides, [t.id]: v } })} rows={4} /></Field>
                          {surface.refAnalysis && (
                            <Field label="Промт «Анализ» (описание стиля референса)">
                              <PromptArea value={settings.promptOverrides[`${t.id}:refanalysis`] ?? DEFAULT_REF_ANALYSIS} onChange={(v) => set({ promptOverrides: { ...settings.promptOverrides, [`${t.id}:refanalysis`]: v } })} rows={5} />
                            </Field>
                          )}
                        </>
                      )}
                    </StageBlock>
                  )}
                </>
              )
            })()}

            {/* списание звёзд по этапам */}
            <div className="mt-1 rounded-xl border border-[#F5C800]/20 bg-[#F5C800]/[0.04] p-4">
              <div className="flex items-center gap-2 text-sm font-semibold mb-3"><Star size={15} className="text-[#F5C800]" /> Списание звёзд по этапам</div>
              <div className="space-y-2">
                {billStages(t).map((st) => {
                  const key = `${t.id}:${st.id}`
                  const cur = billCostOf(t, st.id, st.cost)
                  return (
                    <div key={st.id} className="flex items-center gap-3">
                      <span className="flex-1 text-[13px] text-white/75 truncate">{st.label}</span>
                      <StarInput value={cur} onCommit={(n) => set({ stageCost: { ...settings.stageCost, [key]: n } })} />
                      <span className="text-[11px] text-white/40 w-20 shrink-0">{cur === 0 ? 'бесплатно' : '★ за этап'}</span>
                    </div>
                  )
                })}
              </div>
              <div className="mt-3 pt-3 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-[12px] text-white/50">Итого за полный проход</span>
                <span className="font-['Unbounded'] font-bold text-[#F5C800] text-[15px]">{billTotal(t)} ★</span>
              </div>
            </div>

            <button onClick={() => set({ promptOverrides: { ...settings.promptOverrides, [t.id]: '', [`${t.id}:refanalysis`]: '' }, systemOverrides: { ...settings.systemOverrides, [t.id]: '' }, toolModels: { ...settings.toolModels, [t.id]: '' }, toolCost: { ...settings.toolCost, [t.id]: defCost(t.id, t.kind) }, stageCost: Object.fromEntries(Object.entries(settings.stageCost).filter(([k]) => !k.startsWith(`${t.id}:`))) })}
              className="mt-4 flex items-center gap-1.5 text-[12px] text-white/45 hover:text-white"><RotateCcw size={13} /> Сбросить инструмент к значениям по умолчанию</button>

            {/* Плейсхолдеры и данные — раскрывающийся блок по активному инструменту */}
            <div className="mt-5 border-t border-white/[0.06] pt-4">
              <button type="button" onClick={() => setDevOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2"><Braces size={14} className="text-[#F5C800]" /><span className="text-[13px] font-semibold">Плейсхолдеры и данные — {t.name}</span></span>
                <ChevronDown size={15} className={`text-white/50 transition-transform ${devOpen ? 'rotate-180' : ''}`} />
              </button>
              {devOpen && (() => {
                const tpl = settings.promptOverrides[t.id] || t.defaultTemplate
                const phs = usedPlaceholders(tpl)
                const refAsImage = !!surface.directRefs   // референс уходит прямым изображением (Photo 2…N)
                const refAsText = !!surface.refAnalysis    // референс описывается текстом (в генерацию фото НЕ уходит)
                // плейсхолдеры итогового промта tool-1/2: система заменяет их данными пользователя
                const T1_PH: [string, string][] = [
                  ['{type}', 'тип товара, например «крем для рук» — из анализа фото, с правками пользователя'],
                  ['{category}', 'категория товара, например «косметика». {categories} — второе имя того же плейсхолдера, работают оба'],
                  ['{specs}', 'все характеристики одной строкой: «Цвет: бежевый, Форма: овальная, …» — из шага «Характеристики»'],
                  ['{advantages}', 'преимущества из блока «О чём рассказать», через точку с запятой'],
                  ['{tagline}', 'текст, который пользователь написал в поле «Дополнить или уточнить» на шаге 2. {wishes} — второе имя, работают оба'],
                  ['{format}', 'формат кадра словами, например «3:4 (строго вертикальный кадр)» — из селектора «Формат»'],
                  ['{resolution}', 'качество из селектора: 1K / 2K / 4K'],
                  ['{lang}', 'язык надписей на карточке — из селектора языка'],
                  ['{color}', 'цвет товара, если он есть среди характеристик (иначе «—»)'],
                ]
                // плейсхолдеры «Обычной генерации» (tool-7): товара и анализа нет — только сцена и настройки
                const T7_PH: [string, string][] = [
                  ['{text}', 'описание сцены из поля пользователя (до 1000 символов). {tagline} и {wishes} — синонимы, работают все'],
                  ['{format}', 'формат кадра словами, например «1:1 (строго квадратный кадр)» — из селектора «Формат»'],
                  ['{resolution}', 'качество из селектора: 1K / 2K / 4K'],
                ]
                // плейсхолдеры «Фото-эффектов» (tool-8): эффект пользователя + настройки кадра
                const T8_PH: [string, string][] = [
                  ['{text}', 'эффект: выбранный пресет + свои слова пользователя (через «; »). {tagline} и {wishes} — синонимы'],
                  ['{format}', 'формат кадра словами, например «1:1 (строго квадратный кадр)» — из селектора «Формат»'],
                  ['{resolution}', 'качество из селектора: 1K / 2K / 4K'],
                ]
                // плейсхолдеры «Своего варианта фона» (tool-9): товар + характеристики + настройки кадра
                const T9_PH: [string, string][] = [
                  ['{type}', 'тип товара, например «мыло туалетное» — из анализа фото, с правками пользователя'],
                  ['{category}', 'категория товара, например «косметика» — поле «Категория»'],
                  ['{specs}', 'все характеристики одной строкой: «Цвет: бежевый, Материал: …» — из шага «Характеристики»'],
                  ['{format}', 'формат кадра словами, например «3:4 (строго вертикальный кадр)» — из селектора «Формат»'],
                  ['{resolution}', 'качество из селектора: 1K / 2K / 4K'],
                ]
                // плейсхолдеры «Создания логотипа» (tool-10): бренд + ниша + цвета по ролям
                const T10_PH: [string, string][] = [
                  ['{brand}', 'название бренда из поля «Название бренда» — единственный текст на логотипе'],
                  ['{type}', 'ниша/товар из поля «Ниша / товар» (пусто → «магазин»)'],
                  ['{colors}', 'цвета по ролям одной строкой: «фон: #1C1C1C; основной цвет логотипа: #F5C800; дополнительный: …»'],
                  ['{format}', 'формат кадра словами, например «1:1 (строго квадратный кадр)» — из селектора «Формат»'],
                  ['{resolution}', 'качество из селектора: 1K / 2K / 4K'],
                ]
                return (
                  <div className="mt-3 space-y-4 text-[12.5px]">
                    {surface.promptFromAnalysis ? (
                      <>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Как ходят данные</div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="neutral">Запрос №1: промт «Анализ» + {t.id === 'tool-7' ? 'Photo 1…5 (референсы)' : t.id === 'tool-10' ? 'Photo 1…4 (референсы)' : t.id === 'tool-9' ? 'Photo 1 (ваш фон)' : 'Photo 1 (референс)'}</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="neutral">ответ = промт генерации</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="yellow">{t.id === 'tool-7' || t.id === 'tool-10' ? 'Запрос №2: готовый промт (без фото)' : 'Запрос №2: промт + Photo 1 (товар)'}</Pill>
                          </div>
                          {surface.templateFallback && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <Pill tone="neutral">Референса нет → один запрос: шаблон + данные ({'{text}'})</Pill><ArrowRight size={12} className="text-white/30" />
                              <Pill tone="yellow">+ Photo 1 (товар)</Pill>
                            </div>
                          )}
                          <p className="text-[11.5px] text-white/40 mt-2">{t.id === 'tool-7'
                            ? 'Референсы уходят только в запрос №1 (первый — главный по стилю). Генерация идёт с нуля по готовому промту — изображения к запросу №2 не прикладываются.'
                            : t.id === 'tool-10'
                            ? 'Референсы логотипов обязательны (от 1 до 4) и уходят только в запрос №1 (первый — главный по стилю). Логотип рисуется с нуля по готовому промту — изображения к запросу №2 не прикладываются.'
                            : t.id === 'tool-9'
                              ? 'В каждом запросе одно фото — Photo 1: в запросе №1 это ВАШ ФОН, в запросе №2 это фото товара. Фото фона в генерацию не уходит — промт «Анализ» описывает сцену настолько точно, чтобы генерация воссоздала её вокруг товара.'
                              : surface.templateFallback
                                ? 'С референсом работает связка из двух запросов (стиль берётся с референса, фото референса в генерацию не уходит). Без референса — обычная генерация по шаблону: выбранный эффект и свои слова пользователя подставляются в {text}.'
                                : 'В каждом запросе одно фото — Photo 1: в запросе №1 это референс, в запросе №2 это фото товара. Фото референса в генерацию не уходит. Если референс не загружен — запрос №1 выполняется без него (промт «Анализ» должен предусмотреть этот случай).'}</p>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры — что это и что подставится</div>
                          <p className="text-[12px] text-white/55 mb-2">Плейсхолдер — слово в фигурных скобках внутри промта. Перед отправкой нейросети система заменяет его реальными данными пользователя. Пример: {t.id === 'tool-7' ? <>«сцена: {'{text}'}» превратится в «сцена: часы на мраморе с золотыми бликами»</> : <>«Сделай карточку для {'{type}'}» превратится в «Сделай карточку для крем для рук»</>}.</p>
                          <div className="rounded-lg border border-white/10 overflow-hidden">
                            {(t.id === 'tool-7' ? T7_PH : t.id === 'tool-8' ? T8_PH : t.id === 'tool-9' ? T9_PH : t.id === 'tool-10' ? T10_PH : T1_PH).map(([k, v]) => (
                              <div key={k} className="grid grid-cols-[110px_1fr] gap-2 px-3 py-1.5 border-b border-white/[0.06] last:border-0">
                                <span className="font-mono text-[#F5C800]">{k}</span><span className="text-white/65">{v}</span>
                              </div>
                            ))}
                          </div>
                          <p className="text-[11px] text-white/40 mt-2">Эти слова живут в итоговом промте, который возвращает запрос №1, — поэтому промт «Анализ» должен сохранять их как есть (DATA-блок дефолтного промта). Если нейросеть вернёт промт вообще без плейсхолдеров — не страшно: система сама допишет блок с данными в конец. Свои слова в скобках (например {'{цвет_фона}'}) не работают — только из этого списка.</p>
                        </div>
                      </>
                    ) : (
                      <>
                        {t.kind === 'image' && (
                          <div>
                            <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Входные изображения</div>
                            <div className="grid sm:grid-cols-2 gap-2">
                              <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 1</span> <span className="text-white/65">{t.id === 'tool-3' ? '— фото модели (человека)' : '— фото пользователя (1-е)'}</span></div>
                              {t.id === 'tool-3' && <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 2</span> <span className="text-white/65">— фото товара (изделия)</span></div>}
                              {refAsImage && <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 2…N</span> <span className="text-white/65">— референсы, уходят прямыми изображениями</span></div>}
                            </div>
                            {refAsText && <p className="text-[11px] text-white/40 mt-2">Референс в генерацию фото НЕ уходит — только его текстовое описание из промта «Анализ».</p>}
                          </div>
                        )}
                        {surface.gen === 'none' ? (
                          <>
                            <div>
                              <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Входные изображения</div>
                              <div className="rounded-lg border border-white/10 bg-[#2e2e2e] px-3 py-2"><span className="font-mono text-[#F5C800]">Photo 1…3</span> <span className="text-white/65">— фото товара; уходят только в этап «Анализ» (текстовый этап работает без фото)</span></div>
                            </div>
                            <div>
                              <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры — что это и что подставится</div>
                              <p className="text-[12px] text-white/55 mb-2">Плейсхолдер — слово в фигурных скобках. Здесь их не нужно писать в промте: система сама пристыковывает данные пользователя к запросу текстового этапа отдельной строкой, в этом порядке.</p>
                              <PHRows rows={[
                                ['{type}', 'тип товара, например «платье» — из анализа фото, с правками пользователя'],
                                ['{category}', 'категория товара, например «одежда» — поле «Категория»'],
                                ['{specs}', 'все характеристики одной строкой: «Цвет: синий, Материал: хлопок, …» — из блока «Характеристики»'],
                                ['{advantages}', 'поле «Пожелания и ключевые слова» — уходит целиком, вместе с ключами'],
                                ['{lang}', 'язык текста — селектор «Язык описания», добавляется приказом к промту этапа'],
                              ]} />
                              <p className="text-[11px] text-white/40 mt-2">Итоговое сообщение нейросети: «Товар: платье. Категория: одежда. Характеристики: Цвет: синий, …. Преимущества: …. Сгенерируй SEO-пакет». Ответ — строгий JSON (title / short / full), его структуру промт этапа менять не должен.</p>
                            </div>
                          </>
                        ) : t.id === 'tool-3' ? (
                          <>
                          <div>
                            <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Как ходят данные</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Pill tone="neutral">Один запрос: промт-шаблон</Pill><ArrowRight size={12} className="text-white/30" />
                              <Pill tone="neutral">+ Photo 1 (модель) + Photo 2 (товар)</Pill><ArrowRight size={12} className="text-white/30" />
                              <Pill tone="yellow">результат — фото примерки</Pill>
                            </div>
                            <p className="text-[11.5px] text-white/40 mt-2">Оба фото уходят прямыми изображениями: лицо и поза берутся с Photo 1, дизайн и цвет изделия — с Photo 2. Геометрию изделия (длина, рукава, крой) задаёт блок PARAMETERS с {'{specs}'}.</p>
                          </div>
                          <div>
                            <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры — что это и что подставится</div>
                            <p className="text-[12px] text-white/55 mb-2">Плейсхолдер — слово в фигурных скобках внутри промта. Перед отправкой нейросети система заменяет его реальными данными пользователя. Пример: «Product: {'{type}'}» превратится в «Product: худи».</p>
                            <PHRows rows={[
                              ['{type}', 'тип изделия, например «худи» — из анализа фото товара, с правками пользователя'],
                              ['{category}', 'категория товара, например «одежда» — поле «Категория»'],
                              ['{specs}', 'все характеристики одной строкой: «Материал: хлопок, Цвет: бежевый, …» — из шага «Характеристики»; в дефолтном промте это блок PARAMETERS (геометрия изделия)'],
                              ['{format}', 'формат кадра словами, например «3:4 (строго вертикальный кадр)» — из селектора «Формат»'],
                            ]} />
                            <p className="text-[11px] text-white/40 mt-2">Дефолтный промт уже содержит все плейсхолдеры (блок PARAMETERS и Aspect ratio в конце) — не удаляйте их при правках. Работают только слова из списка: своё (например {'{цвет}'}) не подставится.</p>
                          </div>
                          </>
                        ) : (
                        <>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Как ходят данные</div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone="neutral">Один запрос: шаблон промта</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="neutral">+ Photo 1{refAsImage ? ' (+ Photo 2…N референсы)' : ''}</Pill><ArrowRight size={12} className="text-white/30" />
                            <Pill tone="yellow">{surface.gen === 'video' ? 'результат — видео' : 'результат — изображение'}</Pill>
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Плейсхолдеры шаблона генерации</div>
                          <p className="text-[12px] text-white/55 mb-2">Плейсхолдер — слово в фигурных скобках внутри промта. Перед отправкой нейросети система заменяет его данными пользователя{surface.ph ? '. У этого инструмента доступны только перечисленные ниже' : ': «фото товара {type} на фоне {text}» превратится в «фото товара кроссовки на фоне мраморной столешницы»'}.</p>
                          <div className="rounded-lg border border-white/10 overflow-hidden">
                            {Object.keys(PH_DESC).filter((k) => !surface.ph || surface.ph.includes(k)).map((k) => {
                              const inTpl = phs.includes(k)
                              return (
                                <div key={k} className="grid grid-cols-[92px_1fr] sm:grid-cols-[112px_1.2fr_1.1fr] gap-2 px-3 py-2 border-b border-white/[0.06] last:border-0 items-baseline">
                                  <span className="flex items-center gap-1.5"><span className="font-mono text-[#F5C800]">{'{' + k + '}'}</span>{inTpl && <span className="text-[9px] px-1 py-px rounded bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30">в шаблоне</span>}</span>
                                  <span className="text-white/75">{PH_DESC[k][0]}</span>
                                  <span className="text-white/40 text-[11px] col-span-2 sm:col-span-1 -mt-1 sm:mt-0">{PH_DESC[k][1]}</span>
                                </div>
                              )
                            })}
                          </div>
                          <p className="text-[11px] text-white/40 mt-2">Зелёная метка — плейсхолдер уже есть в текущем шаблоне. Работают только слова из списка: своё (например <span className="font-mono">{'{цвет}'}</span>) не подставится.</p>
                        </div>
                        </>
                        )}
                      </>
                    )}
                  </div>
                )
              })()}
            </div>

            {/* Инструкция по созданию промтов — раскрывающийся блок */}
            <div className="mt-4 border-t border-white/[0.06] pt-4">
              <button type="button" onClick={() => setGuideOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2"><BookOpen size={14} className="text-[#F5C800]" /><span className="text-[13px] font-semibold">Инструкция по созданию промтов</span></span>
                <ChevronDown size={15} className={`text-white/50 transition-transform ${guideOpen ? 'rotate-180' : ''}`} />
              </button>
              {guideOpen && (() => {
                /* список гайдов = ровно этапы активного инструмента, в порядке пайплайна */
                const keys: string[] = [...surface.stages]
                if (surface.refAnalysis) keys.push(surface.promptFromAnalysis ? (t.id === 'tool-9' ? 'refprompt-bg' : t.id === 'tool-10' ? 'refprompt-logo' : 'refprompt') : 'refanalysis')
                if (surface.gen === 'image' && (!surface.promptFromAnalysis || surface.templateFallback)) keys.push(t.id === 'tool-3' ? 'gen-tryon' : 'gen-image')
                if (surface.gen === 'video') keys.push('gen-video')
                const guides = keys.map((k) => ({ k, g: STAGE_GUIDE[k] })).filter((x) => x.g)
                return (
                  <div className="mt-3 space-y-3 text-[12.5px] text-white/70 leading-relaxed">
                    <p className="text-[12px] text-white/45">Инструкция собрана под «{t.name}»: ниже — каждый этап этого инструмента, что он делает и как писать его промт.</p>
                    {guides.map(({ k, g }, i) => (
                      <div key={k} className="rounded-xl border border-white/[0.08] bg-[#242424] p-4">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="w-5 h-5 rounded-full bg-[#F5C800]/12 border border-[#F5C800]/35 text-[#F5C800] text-[10.5px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                          <span className="font-semibold text-[13px] text-white/90">{g.title}</span>
                        </div>
                        <p className="text-[12px] text-white/50">{g.what}</p>
                        <div className="grid sm:grid-cols-2 gap-3 mt-3">
                          <div>
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#22C55E] mb-1.5">Стоит делать</div>
                            <ul className="space-y-1">
                              {g.dos.map((s, j) => <li key={j} className="flex gap-1.5 text-[12px] text-white/65"><span className="text-[#22C55E] shrink-0">✓</span>{s}</li>)}
                            </ul>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#EF4444] mb-1.5">Не делать</div>
                            <ul className="space-y-1">
                              {g.donts.map((s, j) => <li key={j} className="flex gap-1.5 text-[12px] text-white/65"><span className="text-[#EF4444] shrink-0">✕</span>{s}</li>)}
                            </ul>
                          </div>
                        </div>
                      </div>
                    ))}
                    {surface.directRefs && <p className="text-[12px] text-white/45">В этом инструменте референсы уходят прямыми изображениями (Photo 2…N) — в промте генерации на них можно ссылаться.</p>}
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-white/45 mb-1.5">Общее</div>
                      <ul className="list-disc pl-4 space-y-1">
                        <li>Пишите простым русским и конкретно: «крупный товар по центру, чистый светлый фон», а не «сделай красиво».</li>
                        <li>Промты этапов-анализов возвращают строгий JSON — формулировки меняйте, структуру ответа нет.</li>
                        <li>Правки действуют только в этом браузере, пока не нажата «Опубликовать» наверху; «Загрузить» — забрать серверные настройки.</li>
                      </ul>
                    </div>
                  </div>
                )
              })()}
            </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <SectionTitle title="Промты и пайплайн" desc="Выберите категорию вкладкой сверху — настройки откроются только для неё. Для каждого этапа (анализ → обработка → генерация) — своя нейросеть, промпт и цена в звёздах." />

      {/* синхронизация с сервером */}
      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-1"><Plug size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Публикация на сервер</span></div>
        <p className="text-[12px] text-white/40 mb-3">Без публикации настройки действуют только в этом браузере. API-токен — из файла .env на сервере (ADMIN_TOKEN).</p>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input type="password" value={settings.serverToken} onChange={(e) => set({ serverToken: e.target.value })} placeholder="API-токен админки" className={`${input} flex-1`} />
          <div className="flex gap-2">
            <button onClick={pull} disabled={!settings.serverToken || busy !== null} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-4 py-2.5 text-sm text-white/70 hover:border-white/25 disabled:opacity-40">{busy === 'pull' ? <Loader2 size={14} className="animate-spin" /> : <CloudDownload size={14} />} Загрузить</button>
            <button onClick={push} disabled={!settings.serverToken || busy !== null} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">{busy === 'push' ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />} Опубликовать</button>
          </div>
        </div>
        {syncMsg && <div className={`mt-2.5 flex items-center gap-1.5 text-[12.5px] ${syncMsg.startsWith('Ошибка') ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{!syncMsg.startsWith('Ошибка') && <Check size={13} />}{syncMsg}</div>}
      </Card>

      {/* себестоимость нейросети + единый лимит токенов */}
      <Card className="mb-5">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2"><Coins size={15} className="text-[#F5C800]" /><span className="font-semibold text-sm">Себестоимость и лимит нейросети</span></div>
          <button onClick={loadZveno} disabled={!settings.serverToken || zvLoading} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-[12px] text-white/70 hover:border-white/25 disabled:opacity-40">{zvLoading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Обновить</button>
        </div>
        <p className="text-[12px] text-white/40 mb-3">Реальный расход у провайдера и цена моделей (₽ за 1000 токенов). Данные по API-токену админки.</p>

        {/* единый лимит токенов */}
        <div className="flex items-center gap-3 mb-4 flex-wrap rounded-xl border border-white/[0.08] bg-[#262626] px-3.5 py-3">
          <Gauge size={16} className="text-[#F5C800] shrink-0" />
          <span className="text-[13px] font-semibold text-white/85">Лимит токенов на ответ</span>
          <StarInput value={settings.maxTokens} onCommit={(n) => set({ maxTokens: Math.max(256, Math.min(32000, n)) })} />
          <span className="text-[11.5px] text-white/40 flex-1 min-w-[200px] leading-snug">Общий пол для этапов анализа и текста — любой модели (включая reasoning) хватит, чтобы не обрезать ответ. На генерацию картинок не влияет. Применяется после «Опубликовать».</span>
        </div>

        {!settings.serverToken ? (
          <div className="text-[12px] text-white/30">Укажите API-токен выше, чтобы увидеть себестоимость по моделям.</div>
        ) : zvErr ? (
          <div className="text-[12px] text-[#EF4444]">{zvErr}</div>
        ) : !zveno ? (
          <div className="text-[12px] text-white/30">{zvLoading ? 'Загрузка…' : 'Нажмите «Обновить».'}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Баланс Zveno</div>
                <div className="font-semibold text-[#22C55E] text-[15px]">{zveno.credits?.balance != null ? `${zveno.credits.balance.toFixed(2)} ₽` : '—'}</div>
              </div>
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Израсходовано всего</div>
                <div className="font-semibold text-[15px]">{zveno.credits?.totalUsage != null ? `${zveno.credits.totalUsage.toFixed(0)} ₽` : '—'}</div>
              </div>
              <div className="rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-2">
                <div className="text-[11px] text-white/40">Учтено по вызовам</div>
                <div className="font-semibold text-[15px]">{zveno.totals.sum_rub.toFixed(2)} ₽ <span className="text-white/40 text-[12px] font-normal">· {zveno.totals.n}</span></div>
              </div>
            </div>

            {zveno.byModel.length ? (
              <div className="rounded-lg border border-white/10 overflow-hidden text-[12px]">
                <div className="grid grid-cols-[1.7fr_0.9fr_0.7fr_0.7fr] gap-2 px-3 py-1.5 bg-white/[0.03] text-white/45 text-[11px] uppercase tracking-wider">
                  <span>Модель</span><span className="text-right">₽/1k вх·вых</span><span className="text-right">токены</span><span className="text-right">расход ₽</span>
                </div>
                {zveno.byModel.map((m) => {
                  const p = priceMap.get(m.model)
                  return (
                    <div key={m.model} className="grid grid-cols-[1.7fr_0.9fr_0.7fr_0.7fr] gap-2 px-3 py-1.5 border-t border-white/[0.05] items-baseline">
                      <span className="truncate text-white/75" title={m.model}>{modelLabel(m.model)} <span className="text-white/30">· {m.n}×</span></span>
                      <span className="text-right font-mono text-white/55">{p ? `${p.in ?? '—'}·${p.out ?? '—'}` : '—'}</span>
                      <span className="text-right text-white/55">{((m.in_tok + m.out_tok) / 1000).toFixed(1)}k</span>
                      <span className="text-right text-[#F5C800]">{m.sum_rub ? m.sum_rub.toFixed(2) : '—'}</span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="text-[12px] text-white/30">Пока нет вызовов с привязкой к модели — появятся после новых генераций.</div>
            )}
          </>
        )}
      </Card>

      <div className="flex items-center gap-2 mb-3"><Wand2 size={16} className="text-[#F5C800]" /><span className="font-['Unbounded'] font-bold text-sm">Инструменты генерации</span></div>

      {/* вкладки категорий: клик — открывается одна категория; лента листается стрелками и колесом мыши */}
      <div className="relative mb-4">
        {arrows.left && (
          <button type="button" onClick={() => scrollTabs(-1)} aria-label="Прокрутить влево"
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#2e2e2e] border border-white/15 shadow-lg flex items-center justify-center text-white/70 hover:text-[#F5C800] hover:border-[#F5C800]/40 transition-colors">
            <ChevronLeft size={16} />
          </button>
        )}
        {arrows.right && (
          <button type="button" onClick={() => scrollTabs(1)} aria-label="Прокрутить вправо"
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#2e2e2e] border border-white/15 shadow-lg flex items-center justify-center text-white/70 hover:text-[#F5C800] hover:border-[#F5C800]/40 transition-colors">
            <ChevronRight size={16} />
          </button>
        )}
        <div ref={tabsRef} onScroll={updateArrows} className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
          {/* tool-11 «Чат с ИИ» настраивается в отдельной вкладке «Чат» — из промтов скрыт */}
          {TOOLS.filter((t) => t.id !== 'tool-11').map((t) => {
            const on = active === t.id
            return (
              <button key={t.id} onClick={() => setActive(t.id)}
                className="relative shrink-0 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors"
                style={{ borderColor: on ? '#F5C800' : 'rgba(255,255,255,0.1)', color: on ? '#F5C800' : 'rgba(255,255,255,0.65)', background: on ? 'rgba(245,200,0,0.1)' : '#242424' }}>
                <t.icon size={15} className={on ? 'text-[#F5C800]' : 'text-white/40'} />
                {t.name}
                {errTools.has(t.id) && <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" title="Есть ошибки за последние 24 часа — см. раздел «Ошибки»" />}
                {hasUnpublished(t) && <span className="w-1.5 h-1.5 rounded-full bg-[#F5C800] shrink-0" title="Есть неопубликованные правки — нажмите «Опубликовать»" />}
              </button>
            )
          })}
        </div>
      </div>

      {renderToolBody(TOOLS.find((t) => t.id === active) ?? TOOLS[0])}
    </div>
  )
}
