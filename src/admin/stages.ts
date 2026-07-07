import { SYSTEM_GENERAL, SYSTEM_SEO, SYSTEM_DESC, SYSTEM_INFO } from '@/lib/ai'

/* Подготовительные этапы пайплайна (модель + промпт настраиваются в админке). */
export interface PipelineStage {
  id: string
  step: string
  kind: 'vision' | 'text'
  defaultModel: string
  defaultPrompt: string
  desc: string
}

export const PIPELINE_STAGES: PipelineStage[] = [
  { id: 'detect', step: 'Анализ фото и определение категории', kind: 'vision', defaultModel: 'google/gemini-2.5-flash-lite', defaultPrompt: SYSTEM_GENERAL, desc: 'Vision-модель распознаёт товар, категорию и характеристики по загруженному фото.' },
  { id: 'seo', step: 'SEO-обработка (название и описания)', kind: 'text', defaultModel: 'mistralai/mistral-small-3.2-24b-instruct', defaultPrompt: SYSTEM_SEO, desc: 'Название, короткое и полное описание карточки на основе анализа.' },
  { id: 'idea', step: 'AI-идея — альтернативное описание', kind: 'text', defaultModel: 'mistralai/mistral-small-3.2-24b-instruct', defaultPrompt: SYSTEM_DESC, desc: 'Кнопка «AI идея» — переписывает полное описание другим вариантом.' },
  { id: 'info', step: 'Текст инфографики (преимущества)', kind: 'text', defaultModel: 'mistralai/mistral-small-3.2-24b-instruct', defaultPrompt: SYSTEM_INFO, desc: 'Генерация 4 коротких преимуществ для вынесения на карточку.' },
]

export const stageById = (id: string) => PIPELINE_STAGES.find((s) => s.id === id)

/* Промпт-поверхность инструмента в админке: РОВНО те промпты, что дергает рантайм —
   по одному полю на каждый реальный этап, через который проходит пользователь.
   Раньше админка показывала всем image-инструментам detect + detail + «Анализ» референса,
   из-за чего висели мёртвые поля. gen: 'none' — финалом служит последний
   подготовительный этап (как SEO-текст «описание» у tool-4). */
export interface PromptSurface {
  stages: string[]                          // этапы-промпты (card/detect/detail/seo/idea/info) по порядку показа
  gen: 'image' | 'text' | 'video' | 'none'  // финальная генерация (none — финал = последний stage)
  refAnalysis?: boolean                     // поле «Анализ» референса (стиль → текст в генерацию): tool-1/2/8
  directRefs?: boolean                      // референсы уходят прямыми изображениями (tool-7/10)
  promptFromAnalysis?: boolean              // tool-1: ответ промта «Анализ» = ГОТОВЫЙ промт генерации
                                            // (2 запроса: анализ+референс → промт; промт+фото товара → картинка); шаблон генерации не используется
  ph?: string[]                             // плейсхолдеры, реально доступные шаблону этого инструмента (пусто = все из справочника)
  templateFallback?: boolean                // tool-8: с референсом — промт из анализа, без референса — шаблон с плейсхолдерами
}

/* Число полей = число реальных этапов инструмента:
   tool-4 GPT-описание — ДВА этапа: «данные» (detect: фото→категория) + «описание» (seo: итоговый текст).
     Кнопка «AI-идея» переген описания работает на дефолтном промте, отдельным полем НЕ выносится. */
export const TOOL_SURFACE: Record<string, PromptSurface> = {
  'tool-1': { stages: ['detect', 'detail'], gen: 'image', refAnalysis: true, promptFromAnalysis: true }, // 3 этапа: анализ → характеристики+текст → генерация (промт из анализа)
  'tool-2': { stages: ['card', 'detail', 'seo', 'idea'], gen: 'image', refAnalysis: true, promptFromAnalysis: true }, // обложка: промт из анализа (2 запроса)
  'tool-3': { stages: ['detect', 'modelspecs'], gen: 'image' }, // фотомодель: 1 запрос — шаблон промта + Photo 1 (модель) + Photo 2 (товар)
  'tool-4': { stages: ['detect', 'seo'], gen: 'none' },   // 2 этапа: данные + описание
  'tool-5': { stages: [], gen: 'video' },                 // 1 этап: генерация видео
  'tool-6': { stages: [], gen: 'image', ph: ['type', 'format'] }, // 1 этап: генерация по шаблону (анализа нет — {type} = «товар»)
  'tool-7': { stages: [], gen: 'image', refAnalysis: true, promptFromAnalysis: true }, // 2 запроса: анализ референсов → готовый промт → генерация с нуля (без фото)
  'tool-8': { stages: [], gen: 'image', refAnalysis: true, promptFromAnalysis: true, templateFallback: true, ph: ['text', 'format'] }, // реф есть → 2 запроса; нет → шаблон с {text}
  'tool-9': { stages: ['detect', 'bgspecs'], gen: 'image', refAnalysis: true, promptFromAnalysis: true }, // фон: анализ фона → промт; генерация с фото товара
  'tool-10': { stages: [], gen: 'image', refAnalysis: true, promptFromAnalysis: true }, // 2 запроса: анализ рефов (обязательны) → готовый промт → генерация с нуля; шаблона-резерва нет
}
