/**
 * Shift & waktu site (WITA). Simpan UTC, tampilkan WITA.
 * Shift malam punya shift_date = tanggal saat shift dimulai. Lihat docs/03-domain-mining.md bagian 2.
 */
import { TZDate } from '@date-fns/tz'
import type { ShiftCode } from '@fms/shared'
import { SITE_TZ } from './format'

export type ShiftWindow = {
  code: ShiftCode
  start: string
  end: string
  name: string
}

export const DEFAULT_SHIFTS: readonly ShiftWindow[] = [
  { code: 'DS', name: 'Shift Siang', start: '06:00', end: '18:00' },
  { code: 'NS', name: 'Shift Malam', start: '18:00', end: '06:00' },
]

export type ShiftInfo = {
  code: ShiftCode
  name: string
  /** tanggal shift (YYYY-MM-DD, kalender WITA saat shift mulai) */
  shiftDate: string
  start: Date
  end: Date
}

function parseHm(hm: string): [number, number] {
  const [h, m] = hm.split(':').map(Number)
  return [h ?? 0, m ?? 0]
}

function ymd(d: TZDate): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function durationMs(s: ShiftWindow): number {
  const [sh, sm] = parseHm(s.start)
  const [eh, em] = parseHm(s.end)
  let min = eh * 60 + em - (sh * 60 + sm)
  if (min <= 0) min += 24 * 60
  return min * 60_000
}

/** Shift yang sedang berjalan pada instan `at`. */
export function shiftAt(
  at: Date,
  shifts: readonly ShiftWindow[] = DEFAULT_SHIFTS,
  tz: string = SITE_TZ,
): ShiftInfo {
  const local = new TZDate(at.getTime(), tz)
  let best: { s: ShiftWindow; start: TZDate } | null = null
  for (const s of shifts) {
    const [h, m] = parseHm(s.start)
    for (const dayOffset of [0, -1]) {
      const start = new TZDate(
        local.getFullYear(),
        local.getMonth(),
        local.getDate() + dayOffset,
        h,
        m,
        0,
        tz,
      )
      if (start.getTime() <= at.getTime() && (!best || start.getTime() > best.start.getTime())) {
        best = { s, start }
      }
    }
  }
  if (!best) throw new Error('Definisi shift tidak lengkap')
  return {
    code: best.s.code,
    name: best.s.name,
    shiftDate: ymd(best.start),
    start: new Date(best.start.getTime()),
    end: new Date(best.start.getTime() + durationMs(best.s)),
  }
}

/** Shift berdasarkan tanggal + kode (mis. untuk laporan). */
export function shiftByDate(
  shiftDate: string,
  code: ShiftCode,
  shifts: readonly ShiftWindow[] = DEFAULT_SHIFTS,
  tz: string = SITE_TZ,
): ShiftInfo {
  const s = shifts.find((x) => x.code === code)
  if (!s) throw new Error(`Shift ${code} tidak dikenal`)
  const [y, mo, d] = shiftDate.split('-').map(Number)
  const [h, m] = parseHm(s.start)
  const start = new TZDate(y ?? 1970, (mo ?? 1) - 1, d ?? 1, h, m, 0, tz)
  return {
    code: s.code,
    name: s.name,
    shiftDate,
    start: new Date(start.getTime()),
    end: new Date(start.getTime() + durationMs(s)),
  }
}

/** Shift sebelumnya dari shift yang diberikan. */
export function previousShift(info: ShiftInfo, shifts: readonly ShiftWindow[] = DEFAULT_SHIFTS): ShiftInfo {
  return shiftAt(new Date(info.start.getTime() - 1), shifts)
}

/** Progres shift 0..1 pada instan `at`. */
export function shiftProgress(info: ShiftInfo, at: Date): number {
  const total = info.end.getTime() - info.start.getTime()
  return Math.min(1, Math.max(0, (at.getTime() - info.start.getTime()) / total))
}

/** Tanggal kalender WITA (YYYY-MM-DD) untuk sebuah instan. */
export function siteDate(at: Date, tz: string = SITE_TZ): string {
  return ymd(new TZDate(at.getTime(), tz))
}

/** Awal hari kalender WITA (00:00) sebagai Date UTC. */
export function startOfSiteDay(at: Date, tz: string = SITE_TZ): Date {
  const l = new TZDate(at.getTime(), tz)
  return new Date(new TZDate(l.getFullYear(), l.getMonth(), l.getDate(), 0, 0, 0, tz).getTime())
}
