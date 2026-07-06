import { useEffect, useState } from 'react'
import { Bot, Coins, Cpu, Eye, EyeOff, Check, X, Loader2, CloudUpload, Search, Play, RefreshCw } from 'lucide-react'
import { Card, SectionTitle, Field, input } from '../ui'
import { saveAdminConfig } from '@/lib/config'
import { type AISettings, configPayload } from '@/workspace/settings'

const API = (import.meta.env.VITE_API_BASE as string | undefined) || 'http://localhost:8717/api'
const DEFAULT_SYSTEM = 'Ты — полезный ассистент сервиса AIROOM. Отвечай по-русски, ясно и по делу. Помогаешь с карточками товаров для маркетплейсов (Wildberries, Ozon), текстами, описаниями и идеями.'

interface CatModel { id: string; name: string; vendor: string; ctx: number | null; in: number | null; out: number | null; visible: boolean }
type TestRes = { loading?: boolean; ok?: boolean; ms?: number; reply?: string; error?: string }

export default function ChatSection({ token, settings, setSettings }: {
  token: string; setToken: (t: string) => void; settings: AISettings; setSettings: (s: AISettings) => void
}) {
  const [cat, setCat] = useState<CatModel[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [q, setQ] = useState('')
  const [onlyVisible, setOnlyVisible] = useState(false)
  const [tests, setTests] = useState<Record<string, TestRes>>({})

  const upd = (patch: Partial<AISettings>) => setSettings({ ...settings, ...patch })

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try {
      const r = await fetch(`${API}/admin/chat-catalog`, { headers: { 'X-Admin-Token': token } })
      if (!r.ok) throw new Error(r.status === 403 ? 'Неверный API-токен' : `HTTP ${r.status}`)
      setCat((await r.json()).models ?? [])
    } catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const visible = new Set(settings.chatVisible)
  const toggle = (id: string) => upd({ chatVisible: visible.has(id) ? settings.chatVisible.filter((x) => x !== id) : [...settings.chatVisible, id] })

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: { loading: true } }))
    try {
      const r = await fetch(`${API}/admin/chat-test`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify({ model: id }) })
      const d = await r.json()
      setTests((t) => ({ ...t, [id]: d }))
    } catch (e) { setTests((t) => ({ ...t, [id]: { ok: false, error: (e as Error).message } })) }
  }
  const testVisible = async () => {
    for (const id of settings.chatVisible) { if (cat.some((m) => m.id === id)) await test(id) }
  }

  const publish = async () => {
    if (!token) { setMsg('Сначала вставьте API-токен (вкладка «Промты»)'); return }
    setBusy(true); setMsg('')
    const cleaned: AISettings = { ...settings, chatMarkup: settings.chatMarkup > 0 ? settings.chatMarkup : 1.5, chatMinStars: settings.chatMinStars >= 1 ? Math.round(settings.chatMinStars) : 1 }
    try { await saveAdminConfig(token, configPayload(cleaned)); setSettings(cleaned); setMsg('Опубликовано — настройки чата действуют для всех') }
    catch (e) { setMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(false) }
  }

  // ≈ звёзд за 1k выходных токенов (по текущему курсу и наценке) — для ориентира цены
  const est1k = (out: number | null) => { const v = (out ?? 0.3) * (settings.chatMarkup || 1.5) / (settings.starRate || 1); return v < 10 ? v.toFixed(1) : String(Math.round(v)) }

  const shown = cat
    .filter((m) => !onlyVisible || visible.has(m.id))
    .filter((m) => { const s = q.trim().toLowerCase(); return !s || m.id.toLowerCase().includes(s) || m.name.toLowerCase().includes(s) || m.vendor.toLowerCase().includes(s) })
    .slice()
    .sort((a, b) => (visible.has(b.id) ? 1 : 0) - (visible.has(a.id) ? 1 : 0))
  const visCount = cat.filter((m) => visible.has(m.id)).length

  return (
    <div>
      <SectionTitle title="Чат с ИИ" desc="Полный каталог нейросетей Zveno. Удалить модель нельзя — только включить/выключить видимость для пользователей. Тариф — по токенам провайдера × наценка." />

      <Card className="mb-4">
        <div className="flex items-center gap-2 mb-3"><Bot size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Общий системный промпт</span></div>
        <textarea value={settings.chatSystem} onChange={(e) => upd({ chatSystem: e.target.value })} rows={4} placeholder={DEFAULT_SYSTEM} className={`${input} resize-y leading-relaxed`} />
        <p className="text-[11.5px] text-white/35 mt-2">Поведение ассистента во всех чатах. Пусто — встроенный промпт (серый плейсхолдер).</p>
      </Card>

      <Card className="mb-4">
        <div className="flex items-center gap-2 mb-3"><Coins size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Тарификация (звёзды по токенам)</span></div>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Наценка на токены (множитель)" hint="К себестоимости токенов у провайдера. 1.5 = +50%.">
            <input type="number" min={1} step={0.1} value={settings.chatMarkup} onChange={(e) => upd({ chatMarkup: Math.max(1, +e.target.value || 1) })} className={`${input} w-32`} />
          </Field>
          <Field label="Минимум звёзд за сообщение" hint="Нижний порог списания за один ответ.">
            <input type="number" min={1} step={1} value={settings.chatMinStars} onChange={(e) => upd({ chatMinStars: Math.max(1, Math.round(+e.target.value || 1)) })} className={`${input} w-32`} />
          </Field>
          <Field label="Лимит чатов на пользователя" hint="Больше этого числа чатов создать нельзя.">
            <input type="number" min={1} step={1} value={settings.chatMaxChats} onChange={(e) => upd({ chatMaxChats: Math.max(1, Math.round(+e.target.value || 1)) })} className={`${input} w-32`} />
          </Field>
        </div>
        <p className="text-[11.5px] text-white/35 mt-3 leading-relaxed">Списание = ⌈ (вход·цена_вх + выход·цена_вых) × наценка ({settings.chatMarkup}) ÷ курс звезды ({settings.starRate} ₽) ⌉, не меньше {settings.chatMinStars} ★. Цены токенов — из каталога Zveno (в таблице ниже). Курс звезды меняется во вкладке «Звёзды».</p>
      </Card>

      <Card className="!p-0 overflow-hidden">
        <div className="p-4 border-b border-white/[0.06]">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div className="flex items-center gap-2"><Cpu size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Нейросети · видно пользователю {visCount} из {cat.length}</span></div>
            <div className="flex items-center gap-2">
              <button onClick={testVisible} disabled={!visCount} className="flex items-center gap-1.5 rounded-lg border border-white/10 text-white/70 px-3 py-2 text-[12.5px] hover:border-[#F5C800]/40 disabled:opacity-40 transition-colors"><Play size={13} /> Проверить видимые</button>
              <button onClick={load} disabled={loading} className="flex items-center gap-1.5 rounded-lg border border-white/10 text-white/70 px-3 py-2 text-[12.5px] hover:border-white/25 disabled:opacity-40 transition-colors">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Обновить</button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg bg-[#2e2e2e] border border-white/10 px-3 py-2 flex-1">
              <Search size={14} className="text-white/35 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: название, id, вендор…" className="flex-1 bg-transparent text-sm outline-none placeholder:text-white/25" />
            </div>
            <button onClick={() => setOnlyVisible((v) => !v)} className="rounded-lg border px-3 py-2 text-[12.5px] transition-colors shrink-0" style={{ borderColor: onlyVisible ? '#F5C800' : 'rgba(255,255,255,0.1)', color: onlyVisible ? '#F5C800' : 'rgba(255,255,255,0.6)' }}>Только видимые</button>
          </div>
          {error && <div className="mt-2 text-[12.5px] text-[#EF4444]">{error}</div>}
        </div>

        <div className="max-h-[560px] overflow-y-auto divide-y divide-white/[0.05] [scrollbar-width:thin]">
          {shown.map((m) => {
            const on = visible.has(m.id); const tr = tests[m.id]
            return (
              <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <button onClick={() => toggle(m.id)} title={on ? 'Скрыть у пользователей' : 'Показать пользователям'} className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors" style={{ background: on ? 'rgba(245,200,0,0.12)' : 'transparent', color: on ? '#F5C800' : 'rgba(255,255,255,0.35)' }}>
                  {on ? <Eye size={17} /> : <EyeOff size={17} />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] truncate">{m.name}</div>
                  <div className="text-[11px] text-white/35 truncate font-mono">{m.id}{m.ctx ? ` · ${Math.round(m.ctx / 1000)}k ctx` : ''}</div>
                </div>
                <div className="hidden sm:block text-right shrink-0 w-[150px]">
                  <div className="text-[11.5px] text-white/55 tabular-nums">{m.in ?? '?'} / {m.out ?? '?'} ₽/1k</div>
                  <div className="text-[10.5px] text-[#F5C800]/80 tabular-nums">≈ {est1k(m.out)} ★/1k вых</div>
                </div>
                <div className="shrink-0 w-[128px] flex items-center justify-end gap-2">
                  {tr?.loading ? <Loader2 size={14} className="animate-spin text-white/40" />
                    : tr?.ok ? <span className="flex items-center gap-1 text-[11px] text-[#22C55E]"><Check size={13} /> {tr.ms}мс</span>
                      : tr && tr.ok === false ? <span className="flex items-center gap-1 text-[11px] text-[#EF4444]" title={tr.error}><X size={13} /> ошибка</span>
                        : null}
                  <button onClick={() => test(m.id)} className="rounded-lg border border-white/10 text-white/60 px-2.5 py-1.5 text-[11.5px] hover:border-[#F5C800]/40 hover:text-[#F5C800] transition-colors">Проверить</button>
                </div>
              </div>
            )
          })}
          {shown.length === 0 && <div className="px-5 py-10 text-center text-sm text-white/30">{token ? (loading ? 'Загрузка каталога…' : 'Ничего не найдено') : 'Вставьте API-токен (вкладка «Промты») и обновите'}</div>}
        </div>
      </Card>

      <div className="flex items-center gap-3 mt-4">
        <button onClick={publish} disabled={busy} className="flex items-center gap-2 bg-[#F5C800] text-[#111] font-['Unbounded'] font-bold text-sm px-6 py-3 rounded-xl disabled:opacity-50">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />} Опубликовать
        </button>
        {msg && <span className="text-[12.5px] text-white/55">{msg}</span>}
      </div>
    </div>
  )
}
