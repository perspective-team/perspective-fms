/**
 * Ketikan jam bebas jadi `HH:MM`: `7`, `07`, `730`, `0730`, `7:30`, `7.30`, `07:30`.
 * Jam 0 sampai 23, menit 0 sampai 59; selain itu null.
 */
export function normalizeClock(raw: string): string | null {
  const t = raw.trim()
  let h: string | undefined
  let m = '00'
  const sep = t.match(/^(\d{1,2})[:.](\d{2})$/)
  if (sep) {
    h = sep[1]
    m = sep[2] ?? '00'
  } else if (/^\d{1,2}$/.test(t)) {
    h = t
  } else if (/^\d{3,4}$/.test(t)) {
    h = t.slice(0, t.length - 2)
    m = t.slice(-2)
  } else {
    return null
  }
  const hh = Number(h)
  const mm = Number(m)
  if (hh > 23 || mm > 59) return null
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

const DAY = 24 * 60

/**
 * Potong rentang menit (boleh lewat tengah malam, start boleh >= 1440) jadi potongan di dalam 0..1440.
 */
export function dayPieces(start: number, end: number): [number, number][] {
  const s = start % DAY
  const e = end - (start - s)
  if (e <= DAY) return [[s, e]]
  return [
    [s, DAY],
    [0, e - DAY],
  ]
}

/** Pilihan jam tiap 15 menit, `00:00` sampai `23:45`. */
export const CLOCK_OPTIONS: readonly string[] = Array.from({ length: 96 }, (_, i) => {
  const min = i * 15
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
})
