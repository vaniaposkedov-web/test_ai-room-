import { useState } from 'react'
const ACCENT = '#F5C800'

/** Área-график с тултипом при наведении. */
export function Area({ data, height = 120, color = ACCENT, fmt = (n: number) => n.toLocaleString('ru-RU'), label = 'Значение' }: { data: { label: string; total: number }[]; height?: number; color?: string; fmt?: (n: number) => string; label?: string }) {
  const w = 600, h = height, pad = 6
  const [hover, setHover] = useState<number | null>(null)
  if (!data.length) return <div className="flex items-center justify-center text-[12px] text-white/25" style={{ height }}>Нет данных за период</div>
  const max = Math.max(...data.map((d) => d.total), 1)
  const step = data.length > 1 ? (w - pad * 2) / (data.length - 1) : 0
  const pts = data.map((d, i) => [pad + i * step, h - pad - (d.total / max) * (h - pad * 2)] as const)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z`
  const id = `g${Math.random().toString(36).slice(2, 7)}`
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(x * (data.length - 1)))))
  }
  const hp = hover != null ? pts[hover] : null

  return (
    <div className="relative" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full" preserveAspectRatio="none">
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.32" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        <path d={area} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hp && <line x1={hp[0]} y1="0" x2={hp[0]} y2={h} stroke="rgba(255,255,255,0.18)" strokeWidth="1" />}
        {hp && <circle cx={hp[0]} cy={hp[1]} r="4" fill={color} stroke="#1c1c1c" strokeWidth="2" />}
      </svg>
      {hover != null && hp && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full" style={{ left: `${(hp[0] / w) * 100}%`, top: hp[1] - 6 }}>
          <div className="rounded-lg border border-white/10 bg-[#1a1a1a] px-2.5 py-1.5 shadow-xl whitespace-nowrap">
            <div className="text-[10px] text-white/40">{data[hover].label}</div>
            <div className="text-[12px] font-semibold" style={{ color }}>{label}: {fmt(data[hover].total)}</div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Горизонтальные бары. */
export function Bars({ data, fmt = (n: number) => n.toLocaleString('ru-RU') }: { data: { label: string; value: number }[]; fmt?: (n: number) => string }) {
  const max = Math.max(...data.map((d) => d.value), 1)
  return (
    <div className="space-y-2.5">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-3 group" title={`${d.label}: ${fmt(d.value)}`}>
          <span className="text-[13px] text-white/70 w-36 shrink-0 truncate">{d.label}</span>
          <div className="flex-1 h-2.5 rounded-full bg-white/[0.06] overflow-hidden"><div className="h-full rounded-full transition-all group-hover:brightness-110" style={{ width: `${(d.value / max) * 100}%`, background: ACCENT }} /></div>
          <span className="text-[12px] text-white/50 w-12 text-right tabular-nums">{fmt(d.value)}</span>
        </div>
      ))}
      {data.length === 0 && <div className="text-[12px] text-white/30">Нет данных.</div>}
    </div>
  )
}

/** Пончиковая диаграмма с подсветкой сектора при наведении. */
export function Donut({ data, size = 132, fmt = (n: number) => n.toLocaleString('ru-RU') }: { data: { label: string; value: number; color: string }[]; size?: number; fmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const total = data.reduce((s, d) => s + d.value, 0) || 1
  const r = size / 2 - 10, c = 2 * Math.PI * r
  let offset = 0
  return (
    <div className="flex items-center gap-5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
        {data.map((d, i) => {
          const len = (d.value / total) * c
          const seg = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={hover === i ? 16 : 12} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} opacity={hover == null || hover === i ? 1 : 0.4} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ transition: 'opacity .15s, stroke-width .15s' }} />
          offset += len
          return seg
        })}
        <circle cx={size / 2} cy={size / 2} r={r - 12} fill="#1c1c1c" />
      </svg>
      <div className="space-y-1.5">
        {data.map((d, i) => (
          <div key={d.label} className="flex items-center gap-2 text-[13px] cursor-default" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ opacity: hover == null || hover === i ? 1 : 0.5 }}>
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
            <span className="text-white/70">{d.label}</span>
            <span className="text-white/40 tabular-nums">{Math.round((d.value / total) * 100)}% · {fmt(d.value)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
