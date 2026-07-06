/* Каталог моделей ZvenoAI для выбора в админке.
   Каждая модель из списка ПРОВЕРЕНА реальным запросом к api.zveno.ai (12.06.2026):
   текстовые/vision — chat-запросом, image — фактической генерацией изображения.
   kind: vision — мультимодальные (анализ фото), text — текстовые, image — генерация изображений. */
// maxVariants — сколько вариантов за один запуск разумно отдавать на этой модели
// (быстрые/лёгкие — больше, тяжёлые «максимум качества» — меньше). Только для image.
export interface ZvenoModel { id: string; label: string; kind: 'vision' | 'text' | 'image' | 'video'; maxVariants?: number }

export const ZVENO_MODELS: ZvenoModel[] = [
  // vision / мультимодальные (анализ фото товара)
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite · быстрая', kind: 'vision' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', kind: 'vision' },
  { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro · точная', kind: 'vision' },
  { id: 'google/gemini-3-flash-preview', label: 'Gemini 3 Flash', kind: 'vision' },
  { id: 'google/gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro · умная', kind: 'vision' },
  { id: 'google/gemini-3.5-flash', label: 'Gemini 3.5 Flash · новая', kind: 'vision' },
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini', kind: 'vision' },
  { id: 'openai/gpt-4o', label: 'GPT-4o', kind: 'vision' },
  { id: 'qwen/qwen2.5-vl-72b-instruct', label: 'Qwen2.5-VL 72B', kind: 'vision' },
  { id: 'anthropic/claude-haiku-4.5', label: 'Claude Haiku 4.5 · быстрая', kind: 'vision' },
  { id: 'anthropic/claude-sonnet-4.5', label: 'Claude Sonnet 4.5 · точная', kind: 'vision' },
  // текстовые (SEO, описания, идеи)
  { id: 'mistralai/mistral-small-3.2-24b-instruct', label: 'Mistral Small 3.2 24B · быстрая', kind: 'text' },
  { id: 'mistralai/mistral-large', label: 'Mistral Large', kind: 'text' },
  { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', kind: 'text' },
  { id: 'qwen/qwen-2.5-72b-instruct', label: 'Qwen 2.5 72B', kind: 'text' },
  { id: 'deepseek/deepseek-chat', label: 'DeepSeek Chat', kind: 'text' },
  { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku', kind: 'text' },
  // генерация изображений (maxVariants — потолок числа вариантов за запуск)
  { id: 'google/gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image · стандарт', kind: 'image', maxVariants: 10 },
  { id: 'google/gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image', kind: 'image', maxVariants: 10 },
  { id: 'google/gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image · максимум качества', kind: 'image', maxVariants: 6 },
  { id: 'openai/gpt-5-image-mini', label: 'GPT-5 Image mini · быстрая', kind: 'image', maxVariants: 12 },
  { id: 'openai/gpt-5-image', label: 'GPT-5 Image', kind: 'image', maxVariants: 8 },
  { id: 'openai/gpt-5.4-image-2', label: 'GPT-5.4 Image 2 · новая', kind: 'image', maxVariants: 8 },
  // видео-генерация (Zveno /v1/videos; каталог сверен 04.07.2026, Kling v3.0 проверен реальной генерацией)
  { id: 'kwaivgi/kling-v3.0-std', label: 'Kling 3.0 Standard · по умолчанию', kind: 'video' },
  { id: 'kwaivgi/kling-v3.0-pro', label: 'Kling 3.0 Pro · максимум качества', kind: 'video' },
  { id: 'kwaivgi/kling-video-o1', label: 'Kling Video O1 · кинематографичный', kind: 'video' },
  { id: 'kwaivgI/kling-2.1-master', label: 'Kling 2.1 Master', kind: 'video' },
  { id: 'kwaivgI/kling-2.1-pro', label: 'Kling 2.1 Pro', kind: 'video' },
  { id: 'kwaivgI/kling-2.1-standard', label: 'Kling 2.1 Standard · дешевле', kind: 'video' },
  { id: 'google/veo-3.1', label: 'Google Veo 3.1 · со звуком', kind: 'video' },
  { id: 'google/veo-3.1-fast', label: 'Google Veo 3.1 Fast', kind: 'video' },
  { id: 'google/veo-3.1-lite', label: 'Google Veo 3.1 Lite · бюджетная', kind: 'video' },
  { id: 'openai/sora-2', label: 'OpenAI Sora 2', kind: 'video' },
  { id: 'openai/sora-2-pro', label: 'OpenAI Sora 2 Pro', kind: 'video' },
  { id: 'bytedance/seedance-2.0', label: 'Seedance 2.0', kind: 'video' },
  { id: 'bytedance/seedance-2.0-fast', label: 'Seedance 2.0 Fast · быстрая', kind: 'video' },
  { id: 'minimax/hailuo-2.3', label: 'MiniMax Hailuo 2.3', kind: 'video' },
  { id: 'alibaba/wan-2.6', label: 'Alibaba Wan 2.6', kind: 'video' },
  { id: 'vidu/vidu-q3', label: 'Vidu Q3', kind: 'video' },
]

// модели, подходящие для этапа (текстовые этапы допускают и мультимодальные модели)
export const modelsForKind = (kind: 'vision' | 'text' | 'image' | 'video'): ZvenoModel[] =>
  kind === 'text' ? ZVENO_MODELS.filter((m) => m.kind === 'text' || m.kind === 'vision') : ZVENO_MODELS.filter((m) => m.kind === kind)

// потолок числа вариантов за один запуск для модели (неизвестная image-модель → дефолт 8)
export const DEFAULT_MAX_VARIANTS = 8
export const maxVariantsForModel = (id: string): number =>
  ZVENO_MODELS.find((m) => m.id === id)?.maxVariants ?? DEFAULT_MAX_VARIANTS
