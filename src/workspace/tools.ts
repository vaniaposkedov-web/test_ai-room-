import type { LucideIcon } from 'lucide-react'
import {
  LayoutTemplate, Package, UserRound, MessageSquareText, Clapperboard, Scan,
  Sparkles, Wand2, Layers, PenTool, Bot,
} from 'lucide-react'
import { loadSettings } from './settings'
import { serverConfig } from '@/lib/config'

export interface GenCtx {
  type: string
  category: string
  specs: { label: string; value: string }[]
  text: string
  format: string
  styleMode: 'copy' | 'inspire'
  hasRef: boolean
}

export interface ToolDef {
  id: string
  num: string
  name: string
  tag: string
  icon: LucideIcon
  desc: string
  kind: 'image' | 'text'
  needsRef?: boolean
  defaultTemplate: string
  defaultSystem?: string
}

const IMG_BASE = 'Первое изображение — фото товара пользователя ({type}). {ref}Соотношение сторон кадра {format}. Высокое качество, фотореализм, без артефактов.'

export const TOOLS: ToolDef[] = [
  { id: 'tool-1', num: '01', name: 'Инфографика', tag: 'Маркетплейс', icon: LayoutTemplate, kind: 'image', needsRef: true, desc: 'Выносим ключевые характеристики прямо на фото товара. Размеры, состав, преимущества — всё в одном кадре.',
    defaultTemplate: `${IMG_BASE} Создай продающую карточку-инфографику для маркетплейса (Wildberries/Ozon): размести товар крупно и аккуратно вынеси текстом НА РУССКОМ преимущества: {advantages}. Чистый профессиональный фон, читаемая современная типографика, акцентный жёлтый цвет.` },
  { id: 'tool-2', num: '02', name: 'Полная карточка товара', tag: 'Полный пакет', icon: Package, kind: 'image', needsRef: true, desc: 'Фото + фон + инфографика + SEO-описание. Готовая карточка под стандарты WB и Ozon за один запрос.',
    defaultTemplate: `${IMG_BASE} Собери готовую продающую обложку карточки: студийный фон, товар в центре, заголовок и преимущества НА РУССКОМ: {advantages}. Премиальный вид, маркетплейс-стандарт.` },
  { id: 'tool-3', num: '03', name: 'ИИ-фотомодель', tag: 'AI Studio', icon: UserRound, kind: 'image', desc: 'Нейросеть одевает вашу одежду на профессиональную модель. Без съёмки, без студии — готово за секунды.',
    defaultTemplate: `${IMG_BASE} Надень товар (одежду/аксессуар с фото) на профессиональную привлекательную модель в полный рост, естественная поза, студийный свет, чистый фон.` },
  { id: 'tool-4', num: '04', name: 'GPT-описание', tag: 'Текст', icon: MessageSquareText, kind: 'text', desc: 'AI пишет продающий заголовок и текст с SEO-ключами под маркетплейс. Ваш товар находят — и покупают.',
    defaultSystem: 'Ты SEO-копирайтер маркетплейсов. Напиши на русском: продающий заголовок (до 80 симв) и описание (3-4 абзаца) с ключевыми словами. Без markdown.',
    defaultTemplate: 'Товар: {type} (категория {category}). Характеристики: {specs}. Преимущества: {advantages}.' },
  { id: 'tool-5', num: '05', name: 'Видео-анимация', tag: 'Видео', icon: Clapperboard, kind: 'image', desc: 'Превращаем фото товара в короткое видео или анимацию. Идеально для Stories, Reels и видеообложек на WB.',
    defaultTemplate: `${IMG_BASE} Сделай эффектный динамичный кадр-обложку для видео: товар в движении, кинематографический свет, размытие фона, ощущение анимации.` },
  { id: 'tool-6', num: '06', name: 'Белый фон', tag: 'Обработка', icon: Scan, kind: 'image', desc: 'Удаляем фон, выравниваем свет и готовим чистое студийное фото под требования маркетплейса. ~15 сек на фото.',
    defaultTemplate: `${IMG_BASE} Удали фон и размести товар на идеально чистом белом студийном фоне (#FFFFFF) с мягкой естественной тенью. Ровный свет, без бликов.` },
  { id: 'tool-7', num: '07', name: 'Обычная генерация', tag: 'Генерация', icon: Sparkles, kind: 'image', desc: 'Создаём фото товара с нуля по описанию или референсу. Lifestyle-сцены, студийный свет, любые фоны.',
    defaultTemplate: `${IMG_BASE} Сгенерируй профессиональное фото товара в красивой сцене: {text}. Lifestyle, студийный свет, премиальный фон.` },
  { id: 'tool-8', num: '08', name: 'Фото-эффекты', tag: 'Эффекты', icon: Wand2, kind: 'image', desc: 'Глубина резкости, световые блики, отражения, дымка и другие кинематографические эффекты на фото товара.',
    defaultTemplate: `${IMG_BASE} Добавь кинематографические эффекты к фото товара: мягкая глубина резкости, световые блики, лёгкие отражения и дымка. Товар чёткий, премиальный вид.` },
  { id: 'tool-9', num: '09', name: 'Свой вариант фона', tag: 'Фон', icon: Layers, kind: 'image', desc: 'Загрузите свой фон и фото товара — нейросеть аккуратно поместит товар на ваш фон с правильным светом, тенями и перспективой.',
    defaultTemplate: 'Первое изображение (Photo 1) — фон/сцена. Второе изображение (Photo 2) — фото товара. Размести товар со второго фото на фоне с первого фото фотореалистично: правильная перспектива и масштаб, естественные тени и отражения, освещение товара согласовано с фоном, аккуратные края без эффекта грубой вставки. Сохрани форму, цвет и детали товара. Соотношение сторон кадра {format}. Высокое качество, без артефактов и текста.' },
  { id: 'tool-10', num: '10', name: 'Создание логотипа', tag: 'Брендинг', icon: PenTool, kind: 'image', desc: 'Разрабатываем логотип и фирменный стиль для вашего магазина на маркетплейсе. Уникально, без шаблонов.',
    defaultTemplate: 'Создай современный минималистичный логотип для магазина на маркетплейсе (товар: {type}). Чистый фон, векторный стиль, лаконично, уникально. Соотношение {format}.' },
  { id: 'tool-11', num: '11', name: 'Чат с ИИ', tag: 'Чат', icon: Bot, kind: 'text', desc: 'Общение с нейросетью на выбор — Gemini, GPT, Claude и другие. История чатов, вложения фото, оплата звёздами по токенам.',
    defaultTemplate: '' },
]

export const getTool = (id: string): ToolDef => TOOLS.find((t) => t.id === id) ?? TOOLS[0]

/* стоимость генерации по умолчанию (за единицу — звёзд).
   Единый источник для визардов, страницы «Инструменты» и админки.
   Реальная цена может быть переопределена в админке (toolCost). */
export const DEFAULT_COST: Record<string, number> = {
  'tool-1': 4, 'tool-2': 2, 'tool-3': 4, 'tool-4': 1, 'tool-5': 110,
  'tool-6': 1, 'tool-7': 3, 'tool-8': 4, 'tool-9': 2, 'tool-10': 4,
}
export const defaultCost = (id: string, kind: 'image' | 'text'): number =>
  DEFAULT_COST[id] ?? (kind === 'image' ? 4 : 1)

/* Этапы инструмента со списанием звёзд за каждый этап.
   Анализ — бесплатный (cost 0); платные этапы суммой ≈ обычной цене инструмента.
   Каждую цену можно переопределить в админке (serverConfig.stageCost / settings.stageCost),
   ключ — `${toolId}:${stageId}`. */
export interface ToolStage { id: string; label: string; cost: number }
export const TOOL_STAGES: Record<string, ToolStage[]> = {
  'tool-1': [{ id: 'analyze', label: 'Анализ фото', cost: 0 }, { id: 'prepare', label: 'Категория и преимущества', cost: 2 }, { id: 'generate', label: 'Генерация карточки', cost: 2 }],
  'tool-2': [{ id: 'analyze', label: 'Анализ товара', cost: 0 }, { id: 'prepare', label: 'SEO и характеристики', cost: 1 }, { id: 'generate', label: 'Фон и обложка', cost: 1 }],
  'tool-3': [{ id: 'analyze', label: 'Анализ товара', cost: 0 }, { id: 'generate', label: 'Примерка на модель', cost: 4 }],
  'tool-4': [{ id: 'analyze', label: 'Анализ фото и ниши', cost: 0 }, { id: 'generate', label: 'SEO-текст', cost: 1 }],
  'tool-5': [{ id: 'analyze', label: 'Анализ кадра', cost: 0 }, { id: 'generate', label: 'Видео до 5 сек (10 сек — ×2)', cost: 110 }],
  'tool-6': [{ id: 'analyze', label: 'Анализ фото', cost: 0 }, { id: 'generate', label: 'Удаление фона и свет', cost: 1 }],
  'tool-7': [{ id: 'compose', label: 'Композиция сцены', cost: 1 }, { id: 'generate', label: 'Рендер изображения', cost: 2 }],
  'tool-8': [{ id: 'analyze', label: 'Анализ кадра', cost: 0 }, { id: 'generate', label: 'Наложение эффекта', cost: 4 }],
  'tool-9': [{ id: 'analyze', label: 'Анализ товара и фона', cost: 0 }, { id: 'generate', label: 'Генерация фото на фоне', cost: 2 }],
  'tool-10': [{ id: 'concept', label: 'Проработка концепции', cost: 1 }, { id: 'generate', label: 'Отрисовка логотипа', cost: 3 }],
}

/* стоимость этапа с учётом переопределений из админки */
export function stageCostOf(toolId: string, stageId: string, fallback: number): number {
  const k = `${toolId}:${stageId}`
  const srv = serverConfig().stageCost?.[k]
  if (typeof srv === 'number' && srv >= 0) return srv
  const loc = loadSettings().stageCost?.[k]
  return typeof loc === 'number' && loc >= 0 ? loc : fallback
}
/* этапы инструмента с резолвом цен (для показа и списания) */
export function toolStages(toolId: string): ToolStage[] {
  const base = TOOL_STAGES[toolId] ?? [{ id: 'generate', label: 'Генерация', cost: defaultCost(toolId, 'image') }]
  return base.map((s) => ({ ...s, cost: stageCostOf(toolId, s.id, s.cost) }))
}
/* полная стоимость = сумма платных этапов */
export const toolTotalCost = (toolId: string): number => toolStages(toolId).reduce((a, s) => a + s.cost, 0)
/* разбивка для показа (совместимость) */
export const costBreakdown = (toolId: string): { label: string; cost: number }[] =>
  toolStages(toolId).map((s) => ({ label: s.label, cost: s.cost }))

const adv = (c: GenCtx) => (c.text ? c.text.split('\n').map((l) => l.replace(/^[✦•\-\s]+/, '').trim()).filter(Boolean) : [])

/* Соотношение сторон задаётся ТЕКСТОМ в промпте (провайдер игнорирует структурный imageConfig,
   но чётко реагирует на словесную формулировку ориентации — проверено). */
const FMT_PHRASE: Record<string, string> = {
  '1:1': '1:1 — строго КВАДРАТНЫЙ кадр',
  '4:5': '4:5 — строго ВЕРТИКАЛЬНЫЙ (портретный) кадр',
  '3:4': '3:4 — строго ВЕРТИКАЛЬНЫЙ (портретный) кадр',
  '9:16': '9:16 — строго ВЕРТИКАЛЬНЫЙ высокий кадр (как Stories)',
  '4:3': '4:3 — строго ГОРИЗОНТАЛЬНЫЙ (альбомный) кадр',
  '16:9': '16:9 — строго ГОРИЗОНТАЛЬНЫЙ широкий кадр',
}
export const formatPhrase = (f: string): string => FMT_PHRASE[f] || f

function fill(tpl: string, c: GenCtx): string {
  return tpl
    .replace(/\{type\}/g, c.type || c.category || 'товар')
    .replace(/\{category\}/g, c.category || '')
    .replace(/\{advantages\}/g, adv(c).join('; ') || 'ключевые преимущества')
    .replace(/\{specs\}/g, c.specs.map((s) => `${s.label}: ${s.value}`).join(', ') || '—')
    .replace(/\{text\}/g, c.text || 'студийный свет, премиальный фон')
    .replace(/\{format\}/g, formatPhrase(c.format))
    // референс больше НЕ уходит фото: его стиль подмешивается ТЕКСТОМ (результат промта «Анализ»),
    // поэтому плейсхолдер {ref} в шаблонах просто очищается
    .replace(/\{ref\}/g, '')
}

export const getTemplate = (toolId: string): string =>
  serverConfig().promptOverrides?.[toolId] || loadSettings().promptOverrides[toolId] || getTool(toolId).defaultTemplate
export const getSystem = (toolId: string): string =>
  serverConfig().systemOverrides?.[toolId] || loadSettings().systemOverrides[toolId] || getTool(toolId).defaultSystem || ''
/* ── Референс через «Анализ» (два запроса) ──
   Режимы «Копия/Вдохновиться» УБРАНЫ. Новая схема: (1) референс + промт «Анализ» → vision
   возвращает текстовое описание стиля; (2) генерация идёт с фото товара БЕЗ фото референса,
   описание стиля подмешивается в промт текстом. Промт анализа правится в админке per-tool
   (ключ `${toolId}:refanalysis` в promptOverrides). */
export const DEFAULT_REF_ANALYSIS =
  'Ты — арт-директор маркетплейса. На изображении — дизайн-референс карточки товара. Опиши его стиль так, чтобы дизайнер воспроизвёл его БЕЗ самого референса: 1) цветовая палитра (конкретные тона, фон); 2) композиция и сетка (где товар, где текст); 3) типографика (характер шрифтов, размеры, регистр); 4) плашки, иконки, рамки и прочие элементы оформления; 5) свет, тени и общее настроение. Пиши сжато, 5–8 пунктов, только про СТИЛЬ. НЕ описывай сам товар с референса и не упоминай его название. Ответ строго НА РУССКОМ, без markdown.'
export const refAnalysisPrompt = (toolId: string): string =>
  serverConfig().promptOverrides?.[`${toolId}:refanalysis`] || loadSettings().promptOverrides[`${toolId}:refanalysis`] || DEFAULT_REF_ANALYSIS

export const buildPrompt = (toolId: string, c: GenCtx): string => fill(getTemplate(toolId), c)
export const buildSystem = (toolId: string): string => getSystem(toolId)
