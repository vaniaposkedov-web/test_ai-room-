import { useState } from 'react'
import { Loader2, CloudUpload, Check, Bot, Clock, MousePointerClick, Eye } from 'lucide-react'
import { Card, SectionTitle, Field, input } from '../ui'
import { fetchAdminConfig, saveAdminConfig } from '@/lib/config'
import { DEFAULT_GIT, type AISettings } from '@/workspace/settings'

/* ── Вкладка «Гит» — настройки гида-помощника ──
   Кнопка-помощник на инструментах: показывается новичкам первые N дней, ведёт тур,
   подсвечивает блоки и кликабельность кнопок. Правки применяются ко ВСЕМ после «Опубликовать». */

function Switch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="relative w-11 h-6 rounded-full transition-colors shrink-0" style={{ background: on ? '#F5C800' : 'rgba(255,255,255,0.14)' }}>
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: on ? '22px' : '2px' }} />
    </button>
  )
}
function Row({ icon: Icon, title, desc, on, onToggle }: { icon: typeof Bot; title: string; desc: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#242424] px-4 py-3">
      <span className="w-9 h-9 rounded-lg bg-[#F5C800]/12 border border-[#F5C800]/25 flex items-center justify-center shrink-0"><Icon size={16} className="text-[#F5C800]" /></span>
      <div className="min-w-0 flex-1"><div className="text-[13px] font-semibold">{title}</div><div className="text-[11.5px] text-white/45">{desc}</div></div>
      <Switch on={on} onToggle={onToggle} />
    </div>
  )
}

export default function GitSection({ token, settings, setSettings }: { token: string; settings: AISettings; setSettings: (s: AISettings) => void }) {
  const git = settings.git ?? DEFAULT_GIT
  const upd = (patch: Partial<typeof git>) => setSettings({ ...settings, git: { ...git, ...patch } })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const publish = async () => {
    if (!token) { setMsg('Ошибка: нет API-токена — войдите в админку заново'); return }
    setBusy(true); setMsg('')
    try {
      // мёржим только настройки Гита поверх текущего серверного конфига (промты и прочее не трогаем)
      const srv = await fetchAdminConfig(token)
      await saveAdminConfig(token, { ...srv, git })
      setMsg('Опубликовано — Гит обновлён для всех пользователей')
    } catch (e) { setMsg(`Ошибка: ${(e as Error).message}`) }
    finally { setBusy(false) }
  }

  return (
    <div>
      <SectionTitle title="Гит — гид-помощник" desc="Дружелюбный помощник на страницах генерации: ведёт по шагам, подсвечивает нужные блоки и показывает кликабельность кнопок. По умолчанию виден новичкам первые дни после регистрации." />

      <Card className="mb-5">
        <div className="flex items-center gap-2 mb-4"><Bot size={16} className="text-[#F5C800]" /><span className="font-semibold text-sm">Поведение Гита</span></div>
        <div className="space-y-2.5">
          <Row icon={Bot} title="Гит включён" desc="Показывать кнопку и туры на инструментах" on={git.enabled} onToggle={() => upd({ enabled: !git.enabled })} />
          <Row icon={Eye} title="Авто-открытие для новичка" desc="Открывать тур сам при первом заходе в инструмент" on={git.autoOpenFirst} onToggle={() => upd({ autoOpenFirst: !git.autoOpenFirst })} />
          <Row icon={MousePointerClick} title="Подсветка кликабельности" desc="Пульс и указатель на кнопках в туре" on={git.pulseButtons} onToggle={() => upd({ pulseButtons: !git.pulseButtons })} />
        </div>

        <div className="mt-4 grid sm:grid-cols-2 gap-3">
          <Field label="Показывать после регистрации, дней" hint="0 = всегда, без ограничения по времени">
            <div className="flex items-center gap-2">
              <Clock size={15} className="text-[#F5C800] shrink-0" />
              <input type="number" min={0} max={365} value={git.trialDays} onChange={(e) => upd({ trialDays: Math.max(0, Math.min(365, Math.round(+e.target.value || 0))) })} className={input} />
            </div>
          </Field>
          <div className="flex items-end">
            <p className="text-[12px] text-white/45">Новичку показывается таймер обратного отсчёта на кнопке — сколько ещё Гит будет помогать. {git.trialDays > 0 ? `Сейчас: ${git.trialDays} дн.` : 'Сейчас: без ограничения.'}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 mt-4 pt-4 border-t border-white/[0.06] flex-wrap">
          <button onClick={publish} disabled={busy || !token} className="flex items-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />} Опубликовать Гита
          </button>
          <span className="text-[11.5px] text-white/35">Изменения увидят все пользователи сразу</span>
          {msg && <span className={`flex items-center gap-1.5 text-[12.5px] ${msg.startsWith('Ошибка') ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{!msg.startsWith('Ошибка') && <Check size={13} />}{msg}</span>}
        </div>
      </Card>

      <Card>
        <div className="text-[12px] text-white/50 leading-relaxed">
          <b className="text-white/80">Как это выглядит у пользователя:</b> справа-сверху, рядом с кнопкой «Назад», появляется кнопка <span className="text-[#F5C800] font-semibold">Гит</span> с таймером остатка триала. По клику инструмент открывается с первого шага, Гит пошагово рассказывает про генерацию и подсвечивает нужные блоки прямо на странице. Тексты туров правятся в коде (<span className="font-mono text-[11px]">src/workspace/GenGuide.tsx</span>, объект <span className="font-mono text-[11px]">TOOL_GUIDES</span>).
        </div>
      </Card>
    </div>
  )
}
