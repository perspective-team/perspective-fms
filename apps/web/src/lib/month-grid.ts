import { plusDays } from '@fms/domain'

/** Bulan + `n` untuk tanggal `YYYY-MM-DD`; tanggal 31 dipotong ke akhir bulan yang lebih pendek. */
export function plusMonths(date: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}

/** Tanggal di kalender bulan `date`: minggu penuh, mulai Senin. */
export function monthGrid(date: string): string[] {
  const first = `${date.slice(0, 8)}01`
  const last = plusDays(plusMonths(first, 1), -1)
  // 0 = Senin
  const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7
  const start = plusDays(first, -weekday(first))
  const end = plusDays(last, 6 - weekday(last))
  const out: string[] = []
  for (let d = start; d <= end; d = plusDays(d, 1)) out.push(d)
  return out
}

/** Potong tanggal ke batas `min` dan `max` (dua-duanya boleh kosong). */
export function clampDay(date: string, min?: string, max?: string): string {
  if (min && date < min) return min
  return max && date > max ? max : date
}

/** Tanggal sesudah tombol keyboard di kalender, null kalau bukan tombol gerak. */
export function moveDay(date: string, key: string, min?: string, max?: string): string | null {
  const days: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
  const step = days[key]
  const to =
    step !== undefined
      ? plusDays(date, step)
      : key === 'PageUp'
        ? plusMonths(date, -1)
        : key === 'PageDown'
          ? plusMonths(date, 1)
          : null
  return to === null ? null : clampDay(to, min, max)
}
