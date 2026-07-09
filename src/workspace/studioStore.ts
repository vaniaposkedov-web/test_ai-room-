import { create } from 'zustand'
import type { ProductSpec } from '@/lib/ai'
import { toolStages } from '@/workspace/tools'

export type Format = '9:16' | '3:4' | '1:1' | '4:3' | '4:5' | '16:9'
export type Resolution = '1k' | '2k' | '4k'
export type StyleMode = 'copy' | 'inspire'

export interface SeoBlock { title: string; short: string; full: string }
/* настройки и этапы генерации — для вкладки «Подробнее» в истории профиля */
export interface GenMeta {
  format?: string      // соотношение сторон
  quality?: string     // 1k / 2k / 4k
  duration?: number    // сек (видео)
  lang?: string        // язык контента (текстовые инструменты)
  count?: number       // сколько вариантов запрошено
  spent?: number       // списано ★ за сессию генерации
  stages?: { label: string; cost: number }[] // этапы инструмента с ценами на момент генерации
}
export interface GenItem {
  id: string
  toolId: string
  toolName: string
  kind: 'image' | 'text'
  image?: string       // обложка (первое изображение пакета)
  images?: string[]    // все изображения, если в одной генерации несколько вариантов
  video?: string       // URL видео (tool-5) — рендерится <video>, а не <img>
  text?: string
  // структурированные блоки (полная карточка товара) — для модалки истории
  photos?: string[]    // фото товара
  covers?: string[]    // обложки карточки
  seo?: SeoBlock       // SEO-описание (название/короткое/полное)
  meta?: GenMeta       // настройки генерации — вкладка «Подробнее»
  liked: boolean
  ts: number
}
export interface Stats { total: number; byTool: Record<string, number>; liked: number }

const STATS_KEY = 'airoom_stats'
const loadStats = (): Stats => {
  try { return { total: 0, byTool: {}, liked: 0, ...JSON.parse(localStorage.getItem(STATS_KEY) || '{}') } } catch { return { total: 0, byTool: {}, liked: 0 } }
}
const saveStats = (s: Stats) => localStorage.setItem(STATS_KEY, JSON.stringify(s))
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/* История генераций живёт между сессиями. Тяжёлые изображения (data:base64) НЕ помещаются
   в localStorage (~5 МБ) — их храним в IndexedDB по id, а в localStorage держим только
   метаданные (id, инструмент, дата, лайк, текст + лёгкие http-ссылки). */
const HIST_KEY = 'airoom_history'
const HIST_MAX = 60

const loadHistory = (): GenItem[] => {
  try { const h = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(h) ? h : [] } catch { return [] }
}
// в localStorage кладём только лёгкое: data:-картинки убираем (они в IndexedDB), http-ссылки оставляем
const dropData = (s?: string) => (s && s.startsWith('data:') ? undefined : s)
const dropDataArr = (a?: string[]) => (a && a.some((s) => s?.startsWith('data:')) ? undefined : a)
function toMeta(h: GenItem[]): GenItem[] {
  return h.map((x) => ({
    ...x,
    image: dropData(x.image),
    images: dropDataArr(x.images),
    photos: dropDataArr(x.photos),  // тяжёлые фото — в IndexedDB, в localStorage только мета
    covers: dropDataArr(x.covers),
    // seo (текст) — лёгкое, остаётся в localStorage
  }))
}
function persistMeta(h: GenItem[]) {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(toMeta(h))) } catch { /* метаданные крошечные, но на всякий */ }
}

/* ── IndexedDB: изображения генераций по ключу = id ── */
const IDB_NAME = 'airoom-studio'
const IDB_STORE = 'gen-images'
type ImgRec = { image?: string; images?: string[]; photos?: string[]; covers?: string[] }
function idbOpen(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(IDB_NAME, 1)
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE) }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch { resolve(null) }
  })
}
async function idbPutImage(id: string, rec: ImgRec) {
  const db = await idbOpen(); if (!db) return
  try { const tx = db.transaction(IDB_STORE, 'readwrite'); tx.objectStore(IDB_STORE).put(rec, id) } catch { /* ignore */ }
}
async function idbAllImages(): Promise<Record<string, ImgRec>> {
  const db = await idbOpen(); if (!db) return {}
  return new Promise((resolve) => {
    const out: Record<string, ImgRec> = {}
    try {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).openCursor()
      req.onsuccess = () => { const c = req.result; if (c) { out[String(c.key)] = c.value as ImgRec; c.continue() } else resolve(out) }
      req.onerror = () => resolve(out)
    } catch { resolve(out) }
  })
}

interface StudioState {
  // billing
  balance: number
  subLeft: number // остаток лимита подписки «Для организаций», ★ (0 — подписки нет)
  setSubLeft: (n: number) => void
  deductBalance: (n: number) => void
  topUp: (n: number) => void
  toast: { text: string; icon?: string } | null
  setToast: (t: { text: string; icon?: string } | null) => void

  // tool selection (select page) — одна категория
  tool: string
  setTool: (id: string) => void

  // editor (infographics)
  productImage: string | null
  refImage: string | null
  styleMode: StyleMode
  category: string
  type: string
  wishes: string         // пожелания пользователя к товару (двухэтапный анализ)
  specs: ProductSpec[]
  infographicText: string
  format: Format
  resolution: Resolution
  resultImage: string | null

  setProductImage: (v: string | null) => void
  setRefImage: (v: string | null) => void
  setStyleMode: (m: StyleMode) => void
  setCategory: (v: string) => void
  setType: (v: string) => void
  setWishes: (v: string) => void
  setSpecs: (s: ProductSpec[]) => void
  updateSpec: (i: number, patch: Partial<ProductSpec>) => void
  setInfographicText: (v: string) => void
  setFormat: (f: Format) => void
  setResolution: (r: Resolution) => void
  setResultImage: (v: string | null) => void
  resetEditor: () => void

  // фоновая генерация: пока идёт — блокирует запуск новой; после завершения показывает «готово»
  bgGen: { toolId: string; toolName: string; startedAt: number } | null
  bgDone: { toolName: string; ok: boolean } | null
  beginBgGen: (toolId: string, toolName: string) => boolean // false = уже идёт другая генерация
  endBgGen: (ok: boolean) => void   // завершение с показом плашки «готово/ошибка»
  cancelBgGen: () => void           // тихая отмена (ошибка валидации сразу после старта)
  ackBgDone: () => void

  // история и статистика
  history: GenItem[]
  stats: Stats
  addGeneration: (g: { toolId: string; toolName: string; kind: 'image' | 'text'; image?: string; images?: string[]; video?: string; text?: string; photos?: string[]; covers?: string[]; seo?: SeoBlock; meta?: GenMeta }) => string
  toggleLike: (id: string) => void
}

export const useStudio = create<StudioState>((set, get) => ({
  balance: 146,
  subLeft: 0,
  setSubLeft: (n) => set({ subLeft: Math.max(0, Math.round(n)) }),
  deductBalance: (n) => set((s) => ({ balance: s.balance - n })),
  topUp: (n) => set((s) => ({ balance: s.balance + n })),
  toast: null,
  setToast: (t) => set({ toast: t }),

  tool: 'tool-1',
  setTool: (id) => set({ tool: id }),

  productImage: null,
  refImage: null,
  styleMode: 'copy',
  category: '',
  type: '',
  wishes: '',
  specs: [],
  infographicText: '',
  format: '3:4',
  resolution: '2k',
  resultImage: null,

  setProductImage: (v) => set({ productImage: v }),
  setRefImage: (v) => set({ refImage: v }),
  setStyleMode: (m) => set({ styleMode: m }),
  setCategory: (v) => set({ category: v }),
  setType: (v) => set({ type: v }),
  setWishes: (v) => set({ wishes: v }),
  setSpecs: (s) => set({ specs: s }),
  updateSpec: (i, patch) => set((st) => ({ specs: st.specs.map((sp, idx) => (idx === i ? { ...sp, ...patch } : sp)) })),
  setInfographicText: (v) => set({ infographicText: v }),
  setFormat: (f) => set({ format: f }),
  setResolution: (r) => set({ resolution: r }),
  setResultImage: (v) => set({ resultImage: v }),
  resetEditor: () =>
    set({ productImage: null, refImage: null, category: '', type: '', wishes: '', specs: [], infographicText: '', resultImage: null }),

  bgGen: null,
  bgDone: null,
  beginBgGen: (toolId, toolName) => {
    if (get().bgGen) return false // уже идёт генерация в фоне — новую не запускаем
    set({ bgGen: { toolId, toolName, startedAt: Date.now() }, bgDone: null })
    return true
  },
  endBgGen: (ok) => set((s) => (s.bgGen ? { bgGen: null, bgDone: { toolName: s.bgGen.toolName, ok } } : {})),
  cancelBgGen: () => set({ bgGen: null }),
  ackBgDone: () => set({ bgDone: null }),

  history: loadHistory(),
  stats: loadStats(),
  addGeneration: (g) => {
    const id = uid()
    // пакет вариантов хранится одним элементом; обложка — первое изображение
    const images = g.images && g.images.length > 1 ? g.images : undefined
    const cover = g.image ?? g.images?.[0]
    set((s) => {
      const byTool = { ...s.stats.byTool, [g.toolId]: (s.stats.byTool[g.toolId] ?? 0) + 1 }
      const stats: Stats = { total: s.stats.total + 1, byTool, liked: s.stats.liked }
      saveStats(stats)
      // этапы инструмента с ценами — снапшот на момент генерации (для вкладки «Подробнее»)
      const meta: GenMeta = { stages: toolStages(g.toolId).map((st) => ({ label: st.label, cost: st.cost })), ...g.meta }
      const item: GenItem = { id, toolId: g.toolId, toolName: g.toolName, kind: g.kind, image: cover, images, video: g.video, text: g.text, photos: g.photos, covers: g.covers, seo: g.seo, meta, liked: false, ts: Date.now() }
      const history = [item, ...s.history].slice(0, HIST_MAX)
      persistMeta(history)
      if (cover || images || g.photos?.length || g.covers?.length) idbPutImage(id, { image: cover, images, photos: g.photos, covers: g.covers }) // тяжёлые картинки — в IndexedDB
      return { history, stats }
    })
    return id
  },
  toggleLike: (id) =>
    set((s) => {
      const history = s.history.map((h) => (h.id === id ? { ...h, liked: !h.liked } : h))
      const delta = history.find((h) => h.id === id)?.liked ? 1 : -1
      const stats: Stats = { ...s.stats, liked: Math.max(0, s.stats.liked + delta) }
      saveStats(stats)
      persistMeta(history)
      return { history, stats }
    }),
}))

/* Гидратация: подтягиваем сохранённые изображения из IndexedDB и доливаем в историю по id
   (localStorage даёт мгновенный рендер метаданных, IndexedDB — сами картинки). */
idbAllImages().then((map) => {
  if (!map || !Object.keys(map).length) return
  useStudio.setState((s) => ({
    history: s.history.map((h) => {
      const rec = map[h.id]
      if (!rec) return h
      return { ...h, image: h.image ?? rec.image, images: h.images ?? rec.images, photos: h.photos ?? rec.photos, covers: h.covers ?? rec.covers }
    }),
  }))
}).catch(() => {})
