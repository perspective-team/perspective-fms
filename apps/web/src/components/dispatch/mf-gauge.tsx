import { classifyMatchFactor, fmtNumber } from '@fms/domain'

const MAX = 2

/** Setengah lingkaran 0 sampai 2, pita seimbang 0,85 sampai 1,15 diarsir, jarum di nilai MF. */
export function MatchFactorGauge({ value, size = 92 }: { value: number; size?: number }) {
  const r = size / 2 - 6
  const cx = size / 2
  const cy = size / 2
  const pt = (v: number) => {
    const a = Math.PI * (1 - Math.min(MAX, Math.max(0, v)) / MAX)
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)] as const
  }
  const arc = (a: number, b: number) => {
    const [x1, y1] = pt(a)
    const [x2, y2] = pt(b)
    return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`
  }
  const [nx, ny] = pt(value)
  const band = classifyMatchFactor(value)
  const tone =
    band === 'balanced'
      ? 'var(--st-operating)'
      : band === 'over'
        ? 'var(--st-delay)'
        : band === 'under'
          ? 'var(--sev-serious)'
          : 'var(--ink-3)'
  return (
    <svg
      width={size}
      height={size / 2 + 8}
      viewBox={`0 0 ${size} ${size / 2 + 8}`}
      role="img"
      aria-label={`Match factor ${fmtNumber(value, 2)}`}
    >
      <path d={arc(0, MAX)} stroke="var(--surface-3)" strokeWidth={8} fill="none" strokeLinecap="round" />
      <path
        d={arc(0.85, 1.15)}
        stroke="var(--st-operating)"
        strokeOpacity={0.45}
        strokeWidth={8}
        fill="none"
      />
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={tone} strokeWidth={3} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={3.5} fill={tone} />
    </svg>
  )
}
