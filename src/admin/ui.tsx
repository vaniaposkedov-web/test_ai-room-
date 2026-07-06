import type { LucideIcon } from 'lucide-react'
import { Search, RefreshCw, Loader2 } from 'lucide-react'

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/[0.08] bg-[#242424] p-5 ${className}`}>{children}</div>
}

export function Stat({ icon: Icon, label, value, sub, accent }: { icon?: LucideIcon; label: string; value: React.ReactNode; sub?: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#242424] p-4">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/35 mb-1.5">{Icon && <Icon size={12} className="text-[#F5C800]" />} {label}</div>
      <div className={`font-['Unbounded'] font-bold text-2xl tabular-nums ${accent ? 'text-[#F5C800]' : 'text-white'}`}>{value}</div>
      {sub && <div className="text-[11px] text-white/35 mt-1">{sub}</div>}
    </div>
  )
}

export function SectionTitle({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5 flex-wrap">
      <div>
        <h2 className="font-['Unbounded'] font-bold text-xl sm:text-2xl">{title}</h2>
        {desc && <p className="text-white/45 text-sm mt-1.5 max-w-2xl">{desc}</p>}
      </div>
      {right}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder = 'Поиск…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#2e2e2e] px-3 py-2.5 w-full sm:w-72">
      <Search size={15} className="text-white/30 shrink-0" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="flex-1 bg-transparent text-sm outline-none placeholder:text-white/25" />
    </div>
  )
}

export function Pill({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'green' | 'red' | 'yellow' | 'neutral' }) {
  const map = {
    green: 'bg-[#22C55E]/12 text-[#22C55E] border-[#22C55E]/25',
    red: 'bg-[#EF4444]/12 text-[#EF4444] border-[#EF4444]/25',
    yellow: 'bg-[#F5C800]/12 text-[#F5C800] border-[#F5C800]/25',
    neutral: 'bg-white/[0.05] text-white/55 border-white/10',
  }[tone]
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${map}`}>{children}</span>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[12px] text-white/50 mb-1.5">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-white/30 mt-1.5">{hint}</p>}
    </div>
  )
}

export const input = 'w-full bg-[#2e2e2e] border border-white/10 rounded-lg px-3 py-2.5 text-sm outline-none focus:border-[#F5C800]/50 placeholder:text-white/20'

/* Бар API-токена: данные раздела тянутся с сервера по X-Admin-Token */
export function TokenBar({ token, setToken, onLoad, loading, error }: { token: string; setToken: (t: string) => void; onLoad: () => void; loading: boolean; error?: string }) {
  return (
    <Card className="mb-5">
      <div className="flex flex-col sm:flex-row gap-2.5">
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="API-токен админки (ADMIN_TOKEN из .env сервера)" className={`${input} flex-1`} />
        <button onClick={onLoad} disabled={!token || loading} className="flex items-center justify-center gap-1.5 rounded-lg bg-[#F5C800] text-[#111] font-semibold px-4 py-2.5 text-sm disabled:opacity-40">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Загрузить
        </button>
      </div>
      {error && <div className="mt-2 text-[12.5px] text-[#EF4444]">{error}</div>}
    </Card>
  )
}
