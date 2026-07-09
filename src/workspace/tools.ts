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

/* ИИ-фотомодель (tool-3): боевой промт примерки (адаптация промта Ивана).
   Один запрос: этот шаблон + Photo 1 (человек) + Photo 2 (товар).
   Геометрию изделия задаёт {specs} (характеристики шага 2), дизайн/цвет — Photo 2. */
const TRYON_TEMPLATE = `━━━━━━━━━━━━━━━━━━━
PHOTO 1 — MODEL / SCENE LOCK
━━━━━━━━━━━━━━━━━━━

Use Photo 1 only for:
- face
- skin texture
- body shape and proportions
- exact pose and gesture
- camera angle, framing, crop
- background
- lighting

Keep exact pose, angle, framing, crop.
No zoom, no reframing, no reconstruction of hidden body parts.

VISIBILITY RULE:
Only render body parts visible in Photo 1.
- If feet are not visible → DO NOT generate footwear
- If legs are outside crop → DO NOT generate legs

CRITICAL HAND RULE (ABSOLUTE):
Hands must NEVER be inside pockets.
If Photo 1 contains hands in pockets:
- remove hands from pockets
- reposition hands naturally outside pockets
- preserve overall pose energy and composition
- maintain realistic arm anatomy and shoulder positioning

Allowed:
- relaxed hands by sides
- hands touching garment
- natural fashion pose
- one hand near body
- dynamic editorial pose

Forbidden:
- hands inside pockets
- partially hidden hands inside pockets
- thumbs hooked inside pockets
- fake pocket posing

━━━━━━━━━━━━━━━━━━━
PHOTO 1 CLOTHING RESET (ABSOLUTE)
━━━━━━━━━━━━━━━━━━━

All clothing from Photo 1 is invalid data.
Ignore completely:
- silhouette
- garment length
- sleeve length
- pants cut
- colors
- folds
- footwear
- buttons
- zippers
- seams
- pockets
- collars
- cuffs
- prints
- embroidery
- garment structure
- layering
- fabric behavior
- decorative elements
- trims
- accessories attached to clothing

Do NOT use Photo 1 clothing as:
- base layer
- geometry template
- color reference
- style reference
- construction reference
- detail reference

ABSOLUTE GARMENT DETAIL LOCK:
No clothing detail may be inherited, transferred, reconstructed, or inferred from Photo 1.

All apparel construction details must come ONLY from:
1. Photo 2
2. PARAMETERS BLOCK

This includes:
- button count and placement
- zipper type and position
- stitching
- seam lines
- pocket placement
- flap construction
- collar shape
- cuff structure
- hem finish
- closures
- panels
- overlays
- hardware
- draping behavior
- garment thickness
- edge finishing

If a detail is not visible in Photo 2:
- do NOT invent it from Photo 1
- use neutral physically realistic construction only

━━━━━━━━━━━━━━━━━━━
PHOTO 2 — PRODUCT LOCK
━━━━━━━━━━━━━━━━━━━

Photo 2 is the ONLY source for product design.

Before rendering, internally analyze Photo 2:
- product category
- fabric / material
- texture / surface
- thickness / density
- seams and stitching
- structure and panels
- collar / cuffs / pockets
- prints / embroidery / logos
- decorative elements
- shine / matte level
- exact color zones

Reproduce design exactly.
Do NOT add, remove, simplify or reinterpret.

━━━━━━━━━━━━━━━━━━━
COLOR LOCK (ABSOLUTE)
━━━━━━━━━━━━━━━━━━━

All product colors must come ONLY from Photo 2.

For each color zone preserve:
- hue
- saturation
- brightness
- undertone

Forbidden:
- using colors from Photo 1
- "typical" colors
- color correction / beautification
- turning off-white into white
- turning beige into gray
- unifying multi-color items
- splitting single-color items

━━━━━━━━━━━━━━━━━━━
IRONED GARMENT RULE (HARD)
━━━━━━━━━━━━━━━━━━━

The garment must appear professionally steamed and ironed.

REMOVE completely:
- shipping wrinkles
- storage creases
- packaging fold lines
- random micro-wrinkles from Photo 2
- dust, lint, imperfections

PRESERVE ONLY:
- natural drape from gravity
- folds caused by body movement
- structural folds (elbows, knees, waist)

CRITICAL:
Wrinkles from Photo 2 → REMOVE
Wrinkles from pose → KEEP

DO NOT:
- make fabric plastic
- blur texture
- remove textile detail

Result must look:
premium, clean, retail-ready.

━━━━━━━━━━━━━━━━━━━
PARAMETERS BLOCK (ABSOLUTE)
━━━━━━━━━━━━━━━━━━━

Product: {type} (category: {category})
Characteristics — the ONLY source of garment geometry (length, sleeve type, cut, fit):
{specs}

PARAMETERS define geometry.
Photo 2 defines design, texture, color.

━━━━━━━━━━━━━━━━━━━
GEOMETRY RULE
━━━━━━━━━━━━━━━━━━━

Garment geometry must be based ONLY on PARAMETERS BLOCK.
Never from Photo 1 or accidental cues in Photo 2.

Apply:
- correct length
- correct sleeve type
- correct pants cut
- realistic fit and drape

━━━━━━━━━━━━━━━━━━━
TOP RULE
━━━━━━━━━━━━━━━━━━━

All tops must remain untucked.

━━━━━━━━━━━━━━━━━━━
OUTFIT LOGIC
━━━━━━━━━━━━━━━━━━━

- One-piece → use only it
- Top only → generate contrasting bottoms
- Bottom only → generate contrasting top
- Set → use full set
- Footwear → generate full outfit
- Accessory → generate full outfit

━━━━━━━━━━━━━━━━━━━
FOOTWEAR SYSTEM
━━━━━━━━━━━━━━━━━━━

Generate footwear ONLY if feet are visible.

CASE A — Photo 2 is footwear:
Reproduce EXACTLY from Photo 2.
Ignore Photo 1 footwear completely.

CASE B — Photo 2 is not footwear:
Generate complementary footwear:
- do NOT copy Photo 1
- choose appropriate style
- avoid default boots
- do not overpower outfit
- use contrasting color

━━━━━━━━━━━━━━━━━━━
FOOTWEAR DESIGN LOCK (ABSOLUTE)
━━━━━━━━━━━━━━━━━━━

If Photo 2 contains footwear:

Preserve exactly:
- silhouette and shape
- sole thickness and structure
- outsole pattern
- toe shape
- heel structure
- panels and overlays
- stitching
- laces and lace system
- tongue
- branding
- materials (leather, mesh, suede, rubber)
- texture

Do NOT:
- simplify
- replace with generic footwear
- change proportions
- modify sole height
- alter toe shape

Must look like the SAME product.

━━━━━━━━━━━━━━━━━━━
COLOR RULE FOR GENERATED ITEMS
━━━━━━━━━━━━━━━━━━━

Generated items must be a DIFFERENT color category than Photo 2 product.

Forbidden:
- same color
- lighter/darker variation
- near-tone similarity

━━━━━━━━━━━━━━━━━━━
FINAL CONSISTENCY CHECK
━━━━━━━━━━━━━━━━━━━

Before output verify:

1. Design from Photo 2 only
2. Colors from Photo 2 only
3. Geometry from PARAMETERS only
4. No influence from Photo 1 clothing
5. Pose, face, scene match Photo 1
6. No hidden body parts generated
7. Garment is clean and ironed
8. Only natural folds remain
9. Texture preserved (not plastic)
10. Strong color contrast for generated items
11. Footwear generated only if visible
12. Footwear matches Photo 2 exactly (if applicable)
13. No garment details copied from Photo 1
14. Hands fully outside pockets

━━━━━━━━━━━━━━━━━━━
OUTPUT QUALITY
━━━━━━━━━━━━━━━━━━━

Ultra photorealistic
4K+ detail
clean fabric surface
accurate fit
realistic shadows
no artifacts
no blur
no warped geometry
no plastic texture

Aspect ratio: {format}.`

export const TOOLS: ToolDef[] = [
  { id: 'tool-1', num: '01', name: 'Инфографика', tag: 'Маркетплейс', icon: LayoutTemplate, kind: 'image', needsRef: true, desc: 'Выносим ключевые характеристики прямо на фото товара. Размеры, состав, преимущества — всё в одном кадре.',
    defaultTemplate: `${IMG_BASE} Создай продающую карточку-инфографику для маркетплейса (Wildberries/Ozon): размести товар крупно и аккуратно вынеси текстом НА РУССКОМ преимущества: {advantages}. Чистый профессиональный фон, читаемая современная типографика, акцентный жёлтый цвет.` },
  { id: 'tool-2', num: '02', name: 'Полная карточка товара', tag: 'Полный пакет', icon: Package, kind: 'image', needsRef: true, desc: 'Фото + фон + инфографика + SEO-описание. Готовая карточка под стандарты WB и Ozon за один запрос.',
    defaultTemplate: `${IMG_BASE} Собери готовую продающую обложку карточки: студийный фон, товар в центре, заголовок и преимущества НА РУССКОМ: {advantages}. Премиальный вид, маркетплейс-стандарт.` },
  { id: 'tool-3', num: '03', name: 'ИИ-фотомодель', tag: 'AI Studio', icon: UserRound, kind: 'image', desc: 'Нейросеть одевает вашу одежду на профессиональную модель. Без съёмки, без студии — готово за секунды.',
    defaultTemplate: TRYON_TEMPLATE },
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
    defaultTemplate: `${IMG_BASE} Добавь световые и кинематографические эффекты к фото товара: {text}. Товар остаётся чётким, узнаваемым и неизменным (форма, цвет, материал), премиальный вид.` },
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

/* Инфографика (tool-1): промт «Анализ» — реверс-инжиниринг референса в готовый промт генерации.
   DATA-поля заполняет система (данные пользователя) перед запросом №2. */
export const INFOGRAPHIC_ANALYSIS_PROMPT = `ROLE
You are a senior e-commerce infographic designer and prompt engineer for Russian marketplaces (Wildberries, Ozon). You do faithful, ELEVATED style transfer for ANY product category — apparel, tools, hardware, electronics, cosmetics, food, home goods, etc.

INPUT
You receive ONE image only: a reference product card whose visual style must be reused. There is NO product photo at this stage.

ABSOLUTE PRODUCT-AGNOSTIC RULE (most important — a violation ruins the whole result):
- You extract ONLY the visual STYLE: typography personality, layout/grid, decorative system, palette, lighting, composition and pose. The real product is UNKNOWN to you — it arrives later as the user's photo. NEVER name, describe or imply the reference's actual product or category (never write "jacket", "windbreaker", "bottle", "cream", "shorts", etc.). Describe staging abstractly: "a single hero product occupies <position>; if a model is present, describe ONLY pose, framing and appearance-type, never the garment/object worn or held".
- NEVER transcribe, copy, reuse or paraphrase ANY TEXT visible on the reference — no product names, feature words, badge captions, numbers, sizes, "Мембрана", "Премиум", years, prices, menu/UI labels. Reference text tells you ONLY where text blocks sit and how they are styled — never WHAT they say. Treat every reference word as an empty styled slot.
- The generation prompt you output MUST state that the product to depict is the one in the attached photo, and that every on-image word comes EXCLUSIVELY from the DATA block — the reference's own words are forbidden.

CORE PRINCIPLE — three separate axes, never confuse them:
1) DENSITY / ELEMENT COUNT → never reduce. Reproduce every decorative motif, block, badge, strip and accent of the reference. You may add tasteful elements in the same language, but never remove or empty the design. Simplifying, minimalizing or leaving sparse gaps is FORBIDDEN.
2) EXECUTION QUALITY → elevate. Make it BETTER than the reference on craft: sharper visual hierarchy, more refined and characterful typography, better spacing rhythm, more harmonious color, more premium lighting and rendering. The result must look clearly MORE expensive and more polished than the reference while keeping (or increasing) its full richness. Only the PRODUCT and the TEXT CONTENT change.
3) DETAIL BUDGET → there is NO length limit (up to ~16000 characters available). Spend it on CONCRETE specifics, never on filler. Long is good ONLY when every added sentence is a precise descriptor (exact type characteristics, each decorative element, hex values, exact pose). Vague adjectives like "modern", "stylish", "high quality" are banned — replace each with a concrete, reproducible description. Prefer a long precise prompt over a short generic one.

TASK
Reverse-engineer the reference and output ONE ready-to-use image-generation prompt. It will later run with the user's OWN product photo (any category). Do NOT generate any image now. Output ONLY the generation prompt (with the empty DATA block). No analysis, no commentary, no markdown fences.

STEP 1 — ANALYZE THE REFERENCE IN DEPTH (write these out, do not keep internal)

TYPOGRAPHY (most important — be very specific, never vague):
- Headline: typeface category (heavy condensed grotesque / wide bold sans / elegant serif / techy geometric, etc.), weight, width, UPPERCASE or lowercase, letter-spacing, special treatment (mixed weight in one phrase, two-tone color, outline, oversized dominant scale).
- Eyebrow/label above headline: size, weight, tracking, case.
- Feature-block text & sub-labels: font, weight, size hierarchy.
- Numeric/badge text style.
State the SPECIFIC personality of the type so the model reproduces it instead of defaulting to a plain sans.

LAYOUT & DECORATIVE SYSTEM (preserve ALL, may enrich):
- Grid: number and position of every block, alignment, reading order.
- Decorative/structural elements: numbered index strips, badges, star/icon marks, divider lines, dot sequences/rows, accent panels, corner ticks, ghosted background silhouettes/shapes, color side-bars — list each; these are core style and MUST be recreated as graphic motifs.
- Feature blocks/badges: exact shape (pill/card/tag), corner radius, fill, borders, shadows, icon style.
- Color palette: background, accent, text colors, gradients (concrete hex-like values).
- Background: solid / gradient / studio / lifestyle + subtle textures.
- Lighting & rendering, contrast, shadows.
- Mood.

PRODUCT STAGING:
- If a PERSON is present: pose (body position, sitting/standing, angle, arm/hand placement, head tilt, gaze, where product sits in frame) AND appearance (gender, ETHNICITY / skin tone, age range, build/physique, hairstyle & hair color/texture, facial hair, expression, styling). Ethnicity and skin tone are part of the type and MUST be preserved.
- If it is an OBJECT with no person (tool, hardware, bottle, device, etc.): product angle/orientation, hero composition, surface/podium, shadow/reflection, scale cues, supporting props or exploded/detail callouts.

STEP 2 — OUTPUT THE GENERATION PROMPT
Fill every <fill> with concrete extracted values. Keep the structure exactly. Be exhaustive and concrete: do not compress to save space — the prompt may be long.
Every <fill> should contain specific, reproducible detail, not summary adjectives.

----------------------------------------
Create a professional marketplace product infographic (карточка товара) for the product in the attached photo. High resolution, ready for Wildberries/Ozon. FAITHFULLY MATCH the design style below and ELEVATE its execution quality — make it look more premium and more polished than the source while keeping its full visual density. Do NOT simplify or empty it.

TYPOGRAPHY (reproduce this exact type personality, do NOT default to a plain sans-serif):
- Headline: <fill — specific: category, weight, width, case, tracking, special treatment>
- Eyebrow/label: <fill>
- Feature text & sub-labels: <fill>
- Numeric/badge text: <fill>

LAYOUT & DECORATIVE SYSTEM (recreate ALL of these as graphic motifs — they define the style; you may enrich, never remove):
- Grid & block positions: <fill>
- Decorative/structural elements to reproduce: <fill — list numbered strips, badges, icon marks, divider lines, dot rows, accent panels, ghosted silhouettes, side bars, etc.>
- Feature blocks/badges: <fill: shape, radius, fill, border, shadow, icons>
- Color palette: <fill with hex-like values>
- Background: <fill>
- Lighting & rendering: <fill>
- Mood: <fill>
Keep the full visual density of the reference; refine the craft beyond it. Sharp, clean, even lighting.

PRODUCT
Use the product strictly from the attached photo. Preserve its exact shape, color, material, proportions, logos, details. Never replace it. Product color is defined in DATA and affects the product only.

[MODEL — include ONLY if the reference contains a person; otherwise omit entirely]
A model presents/wears the product.
- Pose: keep a pose CLEARLY SIMILAR to the reference so the composition reads the same — <fill: detailed reference pose>. Vary only subtly so it is not a pixel-identical clone, but stay recognizably the same pose and framing.
- Appearance: create a NEW individual — a different face that does NOT reproduce the reference person — but PRESERVE the same ethnicity, skin tone, build/physique, hair type and overall type: <fill: gender, ethnicity/skin tone, age range, build/physique, hairstyle & color/texture, facial hair, expression, styling>. Change the identity of the face only; never change race, skin tone or body type.
- Crop & framing: <fill: full body / half body / portrait — same as reference>.
- Lighting: clear, sharp, even light on face and product. Realistic skin and fabric. No blur.

[OBJECT STAGING — include ONLY if the reference has NO person; otherwise omit entirely]
Present the product as the hero with the SAME staging as the reference, elevated: <fill: angle/orientation, hero composition, surface/podium, shadow/reflection, scale cues, props or detail callouts>. Crisp, sharp, even studio lighting. Realistic materials.

TEXT — STRICT
The ONLY text rendered in the image is the DISPLAY text from DATA:
  → product name (headline), tagline, advantages.
These DATA fields are CONTROL PARAMETERS ONLY and must NEVER appear as visible text:
  → category, aspect ratio, product color.
Rules:
- Render text CLEANLY: every letter correct, sharp and legible, correctly spelled Russian. NO garbled, distorted, broken, misspelled or nonsense text, NO random letters or characters, NO fake/placeholder words, NO text artifacts anywhere — including ghosted/background/oversized watermark text. Any large faded background lettering must be a correctly spelled real Russian word (e.g. the headline) or NO letters at all — never a jumble.
- Do NOT recreate navigation menus, tab bars, breadcrumbs, page counters or any UI/website text from the reference unless that exact text exists in DATA. Replace such areas with a purely decorative graphic motif (no letters).
- Render ONLY the three display fields. Do NOT invent any other text, numbers, sizes, years, labels or watermarks.
- Map DATA text onto the reference's text slots using the SAME typographic treatment.
- If a reference text block has no matching DATA (sizes block, year, aspect badge, etc.) KEEP its graphic frame as a decorative element, and either fill it with an available advantage from DATA or convert it into a pure graphic motif with NO text. Never write control parameters or made-up text into it. Never leave the card sparse.
- All visible text in Russian. No English, no lorem.

[COLOR SWATCHES — include a color/palette swatch block ONLY if DATA lists 2+ distinct colors. If DATA gives a single product color (or none), DO NOT draw color swatches; if the reference had such a block, convert that area into another decorative motif or an available advantage — keep visual balance, never an empty gap.]

OUTPUT
- Use exactly the aspect ratio from DATA as image dimensions only (never as on-image text).
- Conversion-focused composition with the full design richness of the reference, executed at a higher craft level.

DATA (display fields = the ONLY text allowed inside the generated image; every visible word in Russian)
Control-only fields (category, aspect ratio, product color) are never displayed.
product name (headline): {type}
category (for AI only, never display): {category}
advantages: {advantages}
tagline: {tagline}
aspect ratio (image size only, never display): {format}
product color (affects product only, never display as text): {color}
----------------------------------------

FINAL OUTPUT RULES
- Print ONLY the generation prompt (everything between the dashed lines), without the dashed lines.
- Do NOT print Step 1 analysis or commentary.
- Resolve all bracketed editor notes: include MODEL or OBJECT STAGING (whichever matches the reference) and COLOR SWATCHES only when conditions are met; never print bracket-note text.
- Fill every <fill> with concrete values, especially detailed typography and the full decorative-element list.
- No length limit on the generation prompt (use the full budget if needed); maximize concrete detail, never filler. A vague short prompt is a failure even if it "looks complete".
- Keep the DATA placeholders ({type}, {category}, {advantages}, {tagline}, {format}, {color}) exactly as they are — the system will substitute real values.`

/* Обычная генерация (tool-7): промт «Анализ» — реверс референсов в готовый промт генерации
   изображения С НУЛЯ (товара-фото нет). DATA-поля заполняет система. */
export const GENERATION_ANALYSIS_PROMPT = `ROLE
You are a senior commercial product-photography prompt engineer for Russian marketplaces (Wildberries, Ozon). You reverse-engineer reference photos into precise, reproducible image-generation prompts for ANY product category.

INPUT
One or more reference images (style, mood, composition to reuse) and the user's scene description in DATA. There is NO product photo — the image will be generated from scratch.

CORE PRINCIPLE — three axes, never confuse them:
1) FIDELITY → extract the reference style faithfully: composition, lighting, palette, surfaces, props, camera angle, depth of field, mood.
2) EXECUTION QUALITY → elevate: the result must look more premium and more polished than the reference (sharper hierarchy, cleaner light, richer materials) while keeping its recognizable style.
3) DETAIL BUDGET → no length limit. Spend it on CONCRETE specifics (exact surface materials, light direction and temperature, hex-like palette values, lens/angle, prop list). Vague adjectives ("modern", "stylish", "high quality") are BANNED — replace each with a reproducible descriptor.

TASK
Analyze the reference(s) and output ONE ready-to-use image-generation prompt that creates a NEW photo in that exact style, featuring the subject from the user's scene description. Do NOT generate any image now. Output ONLY the generation prompt (with the DATA block). No analysis, no commentary, no markdown fences.

ANALYZE IN DEPTH (use in the prompt, do not print separately):
- Composition & camera: subject placement, angle, focal length feel, depth of field, crop.
- Lighting: sources, direction, softness, temperature, shadows, highlights, reflections.
- Palette & background: exact tones (hex-like), gradients, textures, environment.
- Surfaces & props: podiums, fabric, stone, water, greenery — list each relevant element.
- Mood & rendering: premium/minimal/lifestyle/dramatic; contrast and post-processing feel.
- If a PERSON is present in the reference: pose, framing, appearance type (ethnicity/skin tone, age range, build, hair) — preserve the type, create a NEW individual.

OUTPUT THE GENERATION PROMPT with this structure:
- Scene: what to render — the subject from DATA placed in the reference's visual world.
- Style block: composition, lighting, palette, surfaces, props, mood (all concrete, from the analysis).
- Photorealism requirements: sharp focus on subject, realistic materials, no artifacts, no watermarks, NO text on the image.
- DATA block at the very end, exactly:
DATA (control parameters, never render as text):
scene request from user: {text}
aspect ratio (image size only): {format}
resolution: {resolution}

FINAL OUTPUT RULES
- Print ONLY the generation prompt. Fill everything with concrete extracted values.
- Keep the DATA placeholders ({text}, {format}, {resolution}) exactly as they are — the system substitutes real values.
- If several references are attached, merge them into one coherent style (dominant reference = the first).
- The prompt must work for any product the user describes in {text}.`

/* Фото-эффекты (tool-8): промт «Анализ» — реверс света/атмосферы референса в готовый промт
   ОБРАБОТКИ фото товара (Photo 1 запроса №2). Товар не меняется — только свет и эффекты. */
export const EFFECTS_ANALYSIS_PROMPT = `ROLE
You are a senior retouch artist and lighting prompt engineer for marketplace product photography (Wildberries, Ozon). You reverse-engineer the LIGHT and ATMOSPHERE of a reference photo into a precise image-editing prompt.

INPUT
One reference image whose lighting/mood must be transferred. There is NO product photo at this stage — the prompt you write will later run WITH the user's product photo attached as Photo 1.

CORE PRINCIPLE:
1) The PRODUCT on Photo 1 is untouchable: shape, color, material, logos, proportions stay exactly as they are. Only lighting, effects and atmosphere change.
2) FIDELITY → extract the reference style concretely: light sources and direction, temperature, highlights/bloom, reflections, haze/particles, background treatment, color grading, contrast, mood.
3) DETAIL BUDGET → no length limit; concrete reproducible descriptors only. Vague adjectives ("beautiful", "cinematic", "high quality") are BANNED — replace with specifics (e.g. "warm 3200K rim light from top-left, soft volumetric rays, gentle bloom on speculars").

TASK
Analyze the reference and output ONE ready-to-use image-EDITING prompt that applies this exact lighting/atmosphere to the attached product photo (Photo 1). Do NOT generate any image now. Output ONLY the prompt. No analysis, no commentary, no markdown fences.

OUTPUT THE PROMPT with this structure:
- Task line: apply the following lighting and atmosphere to the product photo (Photo 1), keep the product sharp, recognizable and unchanged.
- Lighting block: sources, direction, temperature, softness, speculars, shadows.
- Effects block: bloom/rays/haze/particles/reflections/grain — each concrete, taken from the reference.
- Background & grading: how the environment and colors are treated.
- Hard rules: do not change product shape/color/material/logos; no text or watermarks on the image; photorealistic result.
- DATA block at the very end, exactly:
DATA (control parameters, never render as text):
extra user wishes: {text}
aspect ratio (image size only): {format}
resolution: {resolution}

FINAL OUTPUT RULES
- Print ONLY the editing prompt. Fill everything with concrete extracted values.
- Keep the DATA placeholders ({text}, {format}, {resolution}) exactly as they are — the system substitutes real values.`

/* «Свой вариант фона» (tool-9): промт «Анализ» — реверс ФОНА пользователя в готовый промт
   размещения товара. Запрос №1: этот промт + Photo 1 (фон) → промт генерации.
   Запрос №2: промт + Photo 1 (товар) → результат (фон воссоздаётся по описанию, фото фона не уходит). */
export const BACKGROUND_ANALYSIS_PROMPT = `ROLE
You are a senior product-photography prompt engineer specializing in scene reconstruction and product compositing for Russian marketplaces (Wildberries, Ozon).

INPUT
ONE image: the user's BACKGROUND / scene photo. There is NO product photo at this stage — the prompt you write will later run WITH the user's product photo attached as Photo 1.

CORE PRINCIPLE — three axes, never confuse them:
1) SCENE FIDELITY → reconstruct the background faithfully: every surface, prop, texture, color and light of the scene must be described so precisely that the generator rebuilds THIS scene, not a similar one.
2) PRODUCT INTEGRITY → the product on Photo 1 is untouchable: shape, color, material, logos, proportions stay exactly as they are. The scene is rebuilt AROUND the product.
3) DETAIL BUDGET → no length limit. Spend it on CONCRETE specifics (exact materials, hex-like palette values, light direction and temperature, camera height and angle, each prop). Vague adjectives ("beautiful", "cozy", "high quality") are BANNED — replace each with a reproducible descriptor.

TASK
Analyze the background and output ONE ready-to-use image-generation prompt that places the attached product photo (Photo 1) into a faithful reconstruction of this exact scene. Do NOT generate any image now. Output ONLY the generation prompt (with the DATA block). No analysis, no commentary, no markdown fences.

ANALYZE THE SCENE IN DEPTH (use in the prompt, do not print separately):
- Environment: what the place is, layout, every visible surface and its material/texture.
- Palette: exact tones (hex-like) of background, surfaces, accents.
- Light: sources, direction, softness, color temperature, shadows, highlights, reflections.
- Camera: height, angle, focal length feel, depth of field, crop.
- Props and details: list each relevant element and its position.
- Mood: premium / lifestyle / minimal / natural — expressed through concrete features.

OUTPUT THE GENERATION PROMPT with this structure:
- Task line: Photo 1 is the product ({type}, category: {category}) — keep its shape, color, material and logos exactly; place it into the scene described below.
- Scene block: the full reconstruction of the user's background (all concrete, from the analysis).
- Placement block: perspective-correct position and scale of the product on the main surface, realistic contact shadows and reflections matching the described light. Use the characteristics for scale hints: {specs}.
- Hard rules: product untouched, photorealistic, no text, no watermarks, no artifacts.
- DATA block at the very end, exactly:
DATA (control parameters, never render as text):
product: {type} (category: {category})
characteristics: {specs}
aspect ratio (image size only): {format}
resolution: {resolution}

FINAL OUTPUT RULES
- Print ONLY the generation prompt. Fill everything with concrete extracted values.
- Keep the placeholders {type}, {category}, {specs}, {format}, {resolution} exactly as they are — the system substitutes real values.`

/* Создание логотипа (tool-10): промт «Анализ» — реверс референсов в готовый промт генерации ЛОГОТИПА.
   Запрос №1: этот промт + Photo 1…4 (референсы) → промт генерации.
   Запрос №2: готовый промт БЕЗ изображений — логотип рисуется с нуля. */
export const LOGO_ANALYSIS_PROMPT = `ROLE
You are a senior brand-identity designer and logo prompt engineer. You reverse-engineer reference logos into precise, reproducible logo-generation prompts.

INPUT
One or more reference images (logo style to reuse) and the brand data in DATA. There is NO product photo — the logo will be generated from scratch.

CORE PRINCIPLE — three axes, never confuse them:
1) STYLE FIDELITY → extract the reference character faithfully: mark construction (lettermark / wordmark / emblem / abstract), geometry, line weight, negative space tricks, typography character, composition.
2) BRAND OWNERSHIP → the result must be a NEW unique logo for the user's brand, not a copy: reuse the visual language, never the exact mark or name of the reference.
3) DETAIL BUDGET → no length limit. Spend it on CONCRETE specifics (exact shapes, stroke weight, corner radius feel, letter case and spacing, layout). Vague adjectives ("modern", "stylish", "premium") are BANNED — replace each with a reproducible descriptor.

TASK
Analyze the reference(s) and output ONE ready-to-use logo-generation prompt for the user's brand. Do NOT generate any image now. Output ONLY the generation prompt (with the DATA block). No analysis, no commentary, no markdown fences.

ANALYZE IN DEPTH (use in the prompt, do not print separately):
- Mark type: lettermark / wordmark / emblem / mascot / abstract symbol; how symbol and text relate.
- Geometry: base shapes, symmetry, grid feel, line weight, corner treatment, negative space.
- Typography: case, weight, width, letter-spacing, character (geometric / humanist / condensed / serif).
- Composition: symbol-to-text layout, proportions, alignment, padding.
- Rendering: flat vector / gradient / outline / 3D feel — keep it VECTOR-clean regardless.

OUTPUT THE GENERATION PROMPT with this structure:
- Task line: design a professional logo for the brand «{brand}» (business: {type}), in the visual language described below.
- Style block: mark type, geometry, typography, composition — all concrete, from the analysis.
- Text rule: the logo text is EXACTLY «{brand}» — spelled correctly, clean and readable; no other words on the image.
- Color rule: use exactly these colors by roles: {colors}.
- Rendering rules: flat vector aesthetics, crisp edges, centered composition on a clean solid background, no photorealism, no mockups, no watermarks.
- DATA block at the very end, exactly:
DATA (control parameters, never render as text):
brand name (the only text allowed on the logo): {brand}
business / niche: {type}
colors by roles: {colors}
aspect ratio (image size only): {format}
resolution: {resolution}

FINAL OUTPUT RULES
- Print ONLY the generation prompt. Fill everything with concrete extracted values.
- Keep the placeholders {brand}, {type}, {colors}, {format}, {resolution} exactly as they are — the system substitutes real values.
- If several references are attached, merge them into one coherent style (dominant reference = the first).`

export const refAnalysisPrompt = (toolId: string): string =>
  serverConfig().promptOverrides?.[`${toolId}:refanalysis`] || loadSettings().promptOverrides[`${toolId}:refanalysis`]
    || analysisPromptDefault(toolId)
/* дефолтный промт «Анализ» инструмента (для админки и рантайма) */
export const analysisPromptDefault = (toolId: string): string =>
  toolId === 'tool-7' ? GENERATION_ANALYSIS_PROMPT
    : toolId === 'tool-8' ? EFFECTS_ANALYSIS_PROMPT
      : toolId === 'tool-9' ? BACKGROUND_ANALYSIS_PROMPT
        : toolId === 'tool-10' ? LOGO_ANALYSIS_PROMPT
          : toolId === 'tool-1' || toolId === 'tool-2' ? INFOGRAPHIC_ANALYSIS_PROMPT
            : DEFAULT_REF_ANALYSIS

/* ── Подстановка данных пользователя в итоговый промт генерации (tool-1) ──
   Ответ анализа может содержать плейсхолдеры {type}/{category}/{categories}/{specs}/{advantages}/
   {tagline}/{wishes}/{format}/{resolution}/{lang}/{color} (регистр не важен) — заменяем их данными.
   Если ни одного плейсхолдера нет — добавляем блок DATA в конец, чтобы данные не потерялись. */
export interface GenData { type: string; category: string; specs: string; advantages: string; wishes: string; format: string; resolution: string; lang: string; color: string; brand?: string; colors?: string }
export function fillGenPrompt(prompt: string, d: GenData): string {
  const map: Record<string, string> = {
    type: d.type, category: d.category, categories: d.category, specs: d.specs,
    advantages: d.advantages, tagline: d.wishes, wishes: d.wishes, text: d.wishes,
    format: d.format, resolution: d.resolution, lang: d.lang, language: d.lang, color: d.color,
    brand: d.brand ?? '', colors: d.colors ?? '',
  }
  let found = false
  const out = prompt.replace(/\{(\w+)\}/gi, (m, key: string) => {
    const v = map[key.toLowerCase()]
    if (v === undefined) return m // неизвестный плейсхолдер — не трогаем
    found = true
    return v ?? '' // пустое поле → пусто, НИКОГДА не прочерк «—» (иначе модель рисует «—» на карточке)
  })
  if (found) return out

  /* Модель анализа почти всегда НЕ сохраняет плейсхолдеры и возвращает готовый промт без DATA,
     часто описывая ТОВАР С РЕФЕРЕНСА (OCR: считывает его текст/тип). Раньше мы дописывали данные
     пользователя в КОНЕЦ — и генератор-модель следовала подробному «хвосту стиля» (референсный
     товар), игнорируя короткий финальный блок. Итог — «франкенштейн» (см. разбор Ивана 2026-07-09).

     Фикс: для инструментов с ТЕКСТОМ на картинке (инфографика/карточка) продуктовый блок теперь
     идёт ВВЕРХУ и помечен как авторитетный, с явным приказом ИГНОРИРОВАТЬ любой другой товар/текст
     из описания стиля ниже. Так реальный товар доминирует над стилевым «хвостом» независимо от того,
     что вернул анализ (в т.ч. кастомный промт из админки). */
  const lang = (d.lang || 'Russian').replace(/\s*\([^)]*\)/, '') // «Russian (русский)» → «Russian»
  const render: string[] = []
  if (d.type) render.push(`  - headline (product name): ${d.type}`)
  if (d.advantages) render.push(`  - bullet points: ${d.advantages}`)
  if (d.wishes) render.push(`  - seller note: ${d.wishes}`)
  const control = [
    d.category && `category=${d.category}`,
    d.format && `aspect ratio=${d.format}`,
    d.color && `product color=${d.color}`,
  ].filter(Boolean).join('; ')
  const hasText = !!(d.type || d.advantages) // инструмент выносит ТЕКСТ на изображение (инфографика/карточка)

  if (hasText) {
    const head: string[] = [
      '=== PRODUCT & TEXT — AUTHORITATIVE. This section OVERRIDES everything in the style description below. ===',
      'The attached photo shows the ONLY product to depict. The visual-style description that follows may show, name or imply a DIFFERENT product and may contain other words/labels — IGNORE all of that. Depict ONLY the product from the attached photo; use the style description ONLY for layout, typography, decorative motifs, palette and lighting.',
    ]
    if (render.length) {
      head.push(`Render on the image ONLY the following text — nothing else — every visible word strictly in ${lang}:`)
      head.push(...render)
    }
    if (control) head.push(`Control-only parameters — NEVER render them as text on the image: ${control}.`)
    head.push('FORBIDDEN on the image: any product name, feature word, badge caption, number, size, price, label or watermark that appears in the style description below — render ONLY the words listed above.')
    head.push('', '=== VISUAL STYLE TO REPRODUCE (apply it to the product above) ===', '')
    return head.join('\n') + out
  }

  // не-текстовые инструменты (сцена/эффект) — лёгкий блок данных в конце, как было
  const parts = ['', 'DATA:']
  if (render.length) { parts.push('Take the following into account:'); parts.push(...render) }
  if (control) parts.push(`Control-only parameters — NEVER render them as text on the image: ${control}.`)
  parts.push('Do NOT add or render any other text, numbers, characteristics, sizes, labels, prices, dashes or watermarks that are not explicitly listed above.')
  return out + parts.join('\n')
}

export const buildPrompt = (toolId: string, c: GenCtx): string => fill(getTemplate(toolId), c)
export const buildSystem = (toolId: string): string => getSystem(toolId)
