/* ─────────────────────────────────
   Настройки рабочей области (редактируются в админке, localStorage)
───────────────────────────────── */
import type { PlanCfg, ServerConfig } from '@/lib/config'

/* антифрод бесплатных AI-вызовов (зеркало серверных дефолтов aiproxy.js) */
export interface AntifraudCfg {
  user5m: number; userDay: number; newUserDay: number; newUserHours: number
  ip5m: number; ipDay: number; cooldownSec: number; burst: number
  dayBudgetRub: number; strikes: number; strikeWindowDays: number; quarantineDays: number
  stageDay: Record<string, number> // персистентные дневные лимиты по стадиям (SQLite на сервере)
}
export const DEFAULT_ANTIFRAUD: AntifraudCfg = {
  user5m: 20, userDay: 80, newUserDay: 15, newUserHours: 24,
  ip5m: 40, ipDay: 200, cooldownSec: 3, burst: 2,
  dayBudgetRub: 300, strikes: 3, strikeWindowDays: 7, quarantineDays: 7,
  stageDay: { options: 20 },
}

/* id моделей, видимых пользователю по умолчанию (зеркало серверного DEFAULT_VISIBLE, проверены) */
export const DEFAULT_CHAT_VISIBLE: string[] = [
  'google/gemini-2.5-flash-lite', 'google/gemini-3-flash-preview', 'openai/gpt-5-chat',
  'openai/gpt-4o-2024-08-06', 'anthropic/claude-sonnet-4.6', 'anthropic/claude-3-haiku',
  'deepseek/deepseek-chat-v3-0324', 'qwen/qwen3-235b-a22b-2507',
]

/* Тарифные планы по умолчанию (пока админ не задал свои). Цена ₽ — явная. */
export const DEFAULT_PLANS: PlanCfg[] = [
  { id: 'start', name: 'Старт', stars: 100, bonus: 0, bonusOn: false, rub: 100, popular: false, hint: 'Попробовать все инструменты' },
  { id: 'studio', name: 'Студия', stars: 300, bonus: 30, bonusOn: true, rub: 300, popular: true, hint: 'Для регулярных карточек' },
  { id: 'business', name: 'Бизнес', stars: 1000, bonus: 200, bonusOn: true, rub: 1000, popular: false, hint: 'Максимальная выгода для магазина' },
]

export interface AISettings {
  promptOverrides: Record<string, string>  // toolId -> шаблон промпта
  systemOverrides: Record<string, string>  // toolId -> system для текстовых
  models: { vision: string; text: string; image: string } // пусто = из env
  toolModels: Record<string, string>       // toolId -> модель генерации для конкретного инструмента (пусто = глобальная)
  toolCost: Record<string, number>         // toolId -> стоимость запроса в звёздах (пусто = дефолт)
  stageCost: Record<string, number>        // `${toolId}:${stageId}` -> цена этапа (пусто = дефолт)
  stages: Record<string, { model: string; prompt: string; cost: number }> // настройки этапов пайплайна (detect/seo/idea/info)
  maxTokens: number // лимит токенов ответа (пол для этапов анализа/текста; защищает от обрезки reasoning-моделей)
  ym: string // ID Яндекс.Метрики
  starRate: number // рублей за 1 звезду
  plans: PlanCfg[] // тарифные пакеты (профиль + лендинг)
  yookassa: { shopId: string; secret: string } // реквизиты ЮКассы
  serverToken: string // X-Admin-Token для синхронизации конфига с сервером
  chatSystem: string          // общий системный промпт «Чата с ИИ» (пусто = серверный дефолт)
  chatMarkup: number          // наценка к себестоимости токенов чата (множитель, напр. 1.5)
  chatMinStars: number        // минимум звёзд за одно сообщение чата
  chatMaxChats: number        // лимит чатов на пользователя
  chatVisible: string[]       // id моделей чата, видимых пользователю (весь каталог — из Zveno)
  antifraud: AntifraudCfg     // лимиты бесплатных AI-вызовов (анализ/AI-идея)
  git: GitCfg                 // помощник-гид «Гит» (кнопка на инструментах, тур, триал)
}

/* Гит — гид-помощник инструментов. Показывается новичкам первые trialDays дней. */
export interface GitCfg {
  enabled: boolean            // включён ли Гит вообще
  trialDays: number           // сколько дней после регистрации показывать (0 = всегда)
  autoOpenFirst: boolean      // авто-открывать тур при первом заходе в инструмент
  pulseButtons: boolean       // подсвечивать кликабельность кнопок (пульс) в туре
}
export const DEFAULT_GIT: GitCfg = { enabled: true, trialDays: 3, autoOpenFirst: true, pulseButtons: true }

const KEY = 'airoom_admin_settings'

const DEFAULTS: AISettings = {
  promptOverrides: {},
  systemOverrides: {},
  models: { vision: '', text: '', image: '' },
  toolModels: {},
  toolCost: {},
  stageCost: {},
  stages: {},
  maxTokens: 4000,
  ym: '',
  starRate: 1,
  plans: DEFAULT_PLANS,
  yookassa: { shopId: '', secret: '' },
  serverToken: '',
  chatSystem: '',
  chatMarkup: 1.5,
  chatMinStars: 1,
  chatMaxChats: 25,
  chatVisible: DEFAULT_CHAT_VISIBLE,
  antifraud: DEFAULT_ANTIFRAUD,
  git: DEFAULT_GIT,
}

export function loadSettings(): AISettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      promptOverrides: raw.promptOverrides ?? {},
      systemOverrides: raw.systemOverrides ?? {},
      models: { ...DEFAULTS.models, ...(raw.models ?? {}) },
      toolModels: raw.toolModels ?? {},
      toolCost: raw.toolCost ?? {},
      stageCost: raw.stageCost ?? {},
      stages: raw.stages ?? {},
      maxTokens: typeof raw.maxTokens === 'number' && raw.maxTokens > 0 ? raw.maxTokens : 4000,
      ym: raw.ym ?? '',
      starRate: typeof raw.starRate === 'number' && raw.starRate > 0 ? raw.starRate : 1,
      plans: Array.isArray(raw.plans) && raw.plans.length ? raw.plans : DEFAULT_PLANS,
      yookassa: { shopId: raw.yookassa?.shopId ?? '', secret: raw.yookassa?.secret ?? '' },
      serverToken: raw.serverToken ?? '',
      chatSystem: typeof raw.chatSystem === 'string' ? raw.chatSystem : '',
      chatMarkup: typeof raw.chatMarkup === 'number' && raw.chatMarkup > 0 ? raw.chatMarkup : 1.5,
      chatMinStars: typeof raw.chatMinStars === 'number' && raw.chatMinStars >= 1 ? raw.chatMinStars : 1,
      chatMaxChats: typeof raw.chatMaxChats === 'number' && raw.chatMaxChats >= 1 ? raw.chatMaxChats : 25,
      chatVisible: Array.isArray(raw.chatVisible) ? raw.chatVisible : DEFAULT_CHAT_VISIBLE,
      antifraud: { ...DEFAULT_ANTIFRAUD, ...(raw.antifraud && typeof raw.antifraud === 'object' ? raw.antifraud : {}) },
      git: { ...DEFAULT_GIT, ...(raw.git && typeof raw.git === 'object' ? raw.git : {}) },
    }
  } catch {
    return DEFAULTS
  }
}

export function saveSettings(s: AISettings) {
  localStorage.setItem(KEY, JSON.stringify(s))
}

/* Полезная нагрузка для публикации на сервер (общий конфиг для всех пользователей).
   Используется и во вкладке «Промты», и во вкладке «Чат» — единый источник payload. */
export function configPayload(s: AISettings): ServerConfig {
  return {
    promptOverrides: s.promptOverrides, systemOverrides: s.systemOverrides,
    toolModels: s.toolModels, toolCost: s.toolCost, stageCost: s.stageCost,
    stages: s.stages, models: s.models, maxTokens: s.maxTokens,
    ym: s.ym, starRate: s.starRate, plans: s.plans,
    chatSystem: s.chatSystem, chatMarkup: s.chatMarkup, chatMinStars: s.chatMinStars, chatMaxChats: s.chatMaxChats, chatVisible: s.chatVisible,
    antifraud: s.antifraud, git: s.git,
  }
}
