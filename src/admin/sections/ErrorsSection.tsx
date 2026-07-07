import { useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw, Loader2, Trash2, ChevronDown, ShieldAlert, Coins, CloudUpload, Unlock, Flame } from 'lucide-react'
import { Card, SectionTitle, Stat, Pill, input, Field } from '../ui'
import { adminErrors, adminClearErrors, adminAntifraud, adminUnquarantine, type SrvError, type AntifraudInfo } from '../api'
import { getTool } from '@/workspace/tools'
import { type AISettings, type AntifraudCfg, configPayload } from '@/workspace/settings'
import { saveAdminConfig } from '@/lib/config'

/* человекочитаемые подписи этапов */
const STAGE_LABEL: Record<string, string> = {
  detect: 'Определение товара', detail: 'Анализ (простой)', detailInspire: 'Анализ (вдохновиться)',
  generate: 'Генерация', info: 'Текст преимуществ', seo: 'SEO-текст', idea: 'AI-идея',
  compose: 'Композиция', collect: 'Сбор данных', upload: 'Загрузка фото',
  options: 'Подсказки значений', 'stage-day': 'Дневной лимит стадии',
  'user-5min': 'Лимит 5 мин (юзер)', 'user-day': 'Дневной лимит (юзер)', 'ip-5min': 'Лимит 5 мин (IP)',
  'ip-day': 'Дневной лимит (IP)', 'global-budget': 'Дневной бюджет исчерпан', 'quarantine-on': 'Включён карантин', 'quarantine-active': 'Запрос в карантине',
}
const stageLabel = (s: string) => STAGE_LABEL[s] || s
const scopeLabel = (s: string) => { if (!s || s === '-') return 'Общее'; if (s === 'antifraud') return 'Антифрод'; return /^tool-/.test(s) ? getTool(s).name : s }
const fmt = (ts: number) => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const fmtD = (ts: number) => new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })

/* ── Антифрод бесплатных AI-вызовов: настройки лимитов + мониторинг дня + карантин ── */
function AntifraudCard({ token, settings, setSettings }: { token: string; settings: AISettings; setSettings: (s: AISettings) => void }) {
  const [info, setInfo] = useState<AntifraudInfo | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const af = settings.antifraud
  const upd = (patch: Partial<AntifraudCfg>) => setSettings({ ...settings, antifraud: { ...af, ...patch } })

  const load = async () => { if (!token) return; try { setInfo(await adminAntifraud(token)) } catch { /* токен */ } }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const publish = async () => {
    setBusy('pub'); setMsg('')
    try { await saveAdminConfig(token, configPayload(settings)); setMsg('Опубликовано — лимиты действуют сразу') }
    catch (e) { setMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(null) }
  }
  const unq = async (userId: number) => {
    setBusy(`u${userId}`)
    try { await adminUnquarantine(token, userId); load() } catch { /* ignore */ } finally { setBusy(null) }
  }
  const N = (v: number, fb = 0) => (Number.isFinite(v) ? Math.max(fb, Math.round(v)) : fb)
  const label = (u: { user_name: string | null; user_email: string | null; user_public_id: string | null; user_id: number }) =>
    u.user_name || u.user_email || (u.user_public_id ? `ID ${u.user_public_id}` : `#${u.user_id}`)

  return (
    <Card className="mb-5">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
        <div className="flex items-center gap-2"><ShieldAlert size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Антифрод бесплатных AI-функций</span></div>
        <div className="flex items-center gap-2 text-[12.5px] text-white/55">
          <Coins size={13} className="text-[#F5C800]" /> Сегодня: <span className="text-white font-semibold tabular-nums">{info?.today.calls ?? '—'} вызовов</span>
          <span className="text-white/30">·</span> <span className="text-[#F5C800] font-semibold tabular-nums">{info ? info.today.rub.toFixed(2) : '—'} ₽</span>
          {af.dayBudgetRub > 0 && info && <span className="text-white/35">из {af.dayBudgetRub} ₽</span>}
        </div>
      </div>
      <p className="text-[12px] text-white/40 mb-4">«Начать анализ», «AI-идея» и другие бесплатные вызовы. Лимиты незаметны обычным пользователям; превышения — в журнале ниже (категория «Антифрод»).</p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Field label="Юзер: за 5 минут"><input type="number" min={1} value={af.user5m} onChange={(e) => upd({ user5m: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Юзер: в сутки"><input type="number" min={1} value={af.userDay} onChange={(e) => upd({ userDay: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Новичок: в сутки" hint={`аккаунту меньше ${af.newUserHours} ч`}><input type="number" min={1} value={af.newUserDay} onChange={(e) => upd({ newUserDay: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="«Новичок» — часов"><input type="number" min={1} value={af.newUserHours} onChange={(e) => upd({ newUserHours: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="IP: за 5 минут"><input type="number" min={1} value={af.ip5m} onChange={(e) => upd({ ip5m: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="IP: в сутки"><input type="number" min={1} value={af.ipDay} onChange={(e) => upd({ ipDay: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Темп: вызовов подряд" hint={`не более за ${af.cooldownSec} c`}><input type="number" min={1} value={af.burst} onChange={(e) => upd({ burst: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Темп: окно, сек"><input type="number" min={0} value={af.cooldownSec} onChange={(e) => upd({ cooldownSec: N(+e.target.value) })} className={input} /></Field>
        <Field label="Бюджет дня, ₽" hint="0 — выключить стоп-кран"><input type="number" min={0} value={af.dayBudgetRub} onChange={(e) => upd({ dayBudgetRub: N(+e.target.value) })} className={input} /></Field>
        <Field label="Карантин: страйков"><input type="number" min={1} value={af.strikes} onChange={(e) => upd({ strikes: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Страйки: окно, дней"><input type="number" min={1} value={af.strikeWindowDays} onChange={(e) => upd({ strikeWindowDays: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Карантин: дней"><input type="number" min={1} value={af.quarantineDays} onChange={(e) => upd({ quarantineDays: N(+e.target.value, 1) })} className={input} /></Field>
        <Field label="Подсказки значений: в сутки" hint="этап «Характеристики», 0 — без лимита; не сбрасывается перезаходом">
          <input type="number" min={0} value={af.stageDay?.options ?? 20} onChange={(e) => upd({ stageDay: { ...af.stageDay, options: N(+e.target.value) } })} className={input} />
        </Field>
      </div>

      <div className="flex items-center gap-3 mt-3.5">
        <button onClick={publish} disabled={busy === 'pub' || !token} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
          {busy === 'pub' ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />} Опубликовать лимиты
        </button>
        <button onClick={load} className="flex items-center gap-1.5 rounded-lg border border-white/10 text-white/60 px-3 py-2.5 text-[12.5px] hover:border-white/25">
          <RefreshCw size={13} /> Обновить
        </button>
        {msg && <span className="text-[12.5px] text-white/55">{msg}</span>}
      </div>

      {(info?.top?.length || info?.quarantined?.length) ? (
        <div className="grid md:grid-cols-2 gap-3 mt-4 pt-4 border-t border-white/[0.06]">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/40 mb-2"><Flame size={12} className="text-[#F5C800]" /> Топ за сегодня</div>
            <div className="space-y-1">
              {(info?.top ?? []).slice(0, 8).map((u) => (
                <div key={u.user_id} className="flex items-center justify-between rounded-lg bg-[#262626] border border-white/[0.05] px-3 py-1.5 text-[12.5px]">
                  <span className="truncate text-white/70">{label(u)}</span>
                  <span className="tabular-nums text-white/50 shrink-0 ml-2">{u.calls} выз.</span>
                </div>
              ))}
              {(info?.top ?? []).length === 0 && <div className="text-[12px] text-white/30">Сегодня бесплатных вызовов не было.</div>}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/40 mb-2"><ShieldAlert size={12} className="text-[#EF4444]" /> В карантине</div>
            <div className="space-y-1">
              {(info?.quarantined ?? []).map((u) => (
                <div key={u.user_id} className="flex items-center justify-between gap-2 rounded-lg bg-[#262626] border border-[#EF4444]/20 px-3 py-1.5 text-[12.5px]">
                  <span className="truncate text-white/70">{label(u)} <span className="text-white/35">до {fmtD(u.quarantined_until)}</span></span>
                  <button onClick={() => unq(u.user_id)} disabled={busy === `u${u.user_id}`} className="flex items-center gap-1 text-[11.5px] text-[#22C55E] hover:underline shrink-0 disabled:opacity-40"><Unlock size={12} /> Снять</button>
                </div>
              ))}
              {(info?.quarantined ?? []).length === 0 && <div className="text-[12px] text-white/30">Никто не в карантине.</div>}
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  )
}

/* Журнал ошибок: серверные (провайдер) и клиентские (парсинг/нет картинки), по категориям и этапам. */
export default function ErrorsSection({ token, setToken, settings, setSettings }: {
  token: string; setToken: (t: string) => void; settings: AISettings; setSettings: (s: AISettings) => void
}) {
  const [errors, setErrors] = useState<SrvError[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  const load = async () => {
    if (!token) return
    setLoading(true); setError('')
    try { setErrors((await adminErrors(token)).errors ?? []) }
    catch (e) { setError((e as Error).message) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [token]) // eslint-disable-line

  const clear = async () => {
    if (!token || !window.confirm('Очистить весь журнал ошибок?')) return
    try { await adminClearErrors(token); setErrors([]) } catch (e) { setError((e as Error).message) }
  }

  const groups = errors.reduce<Record<string, SrvError[]>>((acc, e) => { (acc[e.scope] ||= []).push(e); return acc }, {})
  const last24 = errors.filter((e) => e.created_at > Date.now() - 864e5).length

  return (
    <div>
      <SectionTitle title="Ошибки" desc="Сбои по этапам генерации (определение, анализ, генерация) — серверные и клиентские. Разбиты по категориям и этапам." />

      <Card className="mb-5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="API-токен админки (ADMIN_TOKEN из .env сервера)" className={`${input} flex-1`} />
          <div className="flex gap-2">
            <button onClick={load} disabled={!token || loading} className="flex items-center justify-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Обновить</button>
            <button onClick={clear} disabled={!token || !errors.length} className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-4 py-2.5 text-sm text-white/60 hover:text-white disabled:opacity-40"><Trash2 size={14} /> Очистить</button>
          </div>
        </div>
        {error && <div className="mt-2 text-[12.5px] text-[#EF4444]">{error}</div>}
      </Card>

      {/* антифрод бесплатных AI-функций: лимиты + мониторинг + карантин */}
      <AntifraudCard token={token} settings={settings} setSettings={setSettings} />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
        <Stat icon={AlertTriangle} label="Всего ошибок" value={errors.length} accent />
        <Stat label="За 24 часа" value={last24} />
        <Stat label="Категорий" value={Object.keys(groups).length} />
      </div>

      {Object.keys(groups).length === 0 && !loading && <Card><div className="text-center text-sm text-white/30 py-6">{token ? 'Ошибок нет 🎉' : 'Вставьте API-токен и нажмите «Обновить»'}</div></Card>}

      <div className="space-y-5">
        {Object.entries(groups).map(([scope, list]) => (
          <div key={scope}>
            <div className="flex items-center gap-2 mb-2"><Pill tone="yellow">{scopeLabel(scope)}</Pill><span className="text-[12px] text-white/40">{list.length} шт.</span></div>
            <div className="space-y-2">
              {list.map((e) => (
                <Card key={e.id}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Pill tone="neutral">{stageLabel(e.stage)}</Pill>
                    <Pill tone="neutral">{e.kind}</Pill>
                    <span className="text-[11px] text-white/35">{fmt(e.created_at)}</span>
                  </div>
                  <div className="mt-1.5 text-[13px] text-white/80">{e.message}</div>
                  {e.detail && (
                    <div className="mt-1.5">
                      <button onClick={() => setOpen(open === e.id ? null : e.id)} className="flex items-center gap-1 text-[11.5px] text-white/40 hover:text-white"><ChevronDown size={12} className={open === e.id ? 'rotate-180' : ''} /> подробности</button>
                      {open === e.id && <pre className="mt-1.5 whitespace-pre-wrap break-words text-[11.5px] text-white/55 bg-[#1c1c1c] border border-white/10 rounded-lg p-2.5 max-h-48 overflow-auto">{e.detail}</pre>}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
