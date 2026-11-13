/** Estimasi unit ready di papan Breakdown (feedback D-13): input jam atau durasi, tampil "14.30" / "besok 06.00". */
import { displayTimeZone, fmtDateShort, fmtTime, plusDays, siteDate, startOfSiteDay } from '@fms/domain'

const DAY_MS = 86_400_000

/**
 * Jam "14:30" / "14.30" (zona tampilan, sama dengan label input) jadi waktu berikutnya yang lewat dari `now`:
 * jam yang sudah lewat hari ini berarti besok. Null kalau format salah. WIB/WITA/WIT tanpa jam musim panas,
 * jadi awal hari + jam aman.
 */
export function etaFromClock(hhmm: string, now: Date): Date | null {
  const m = /^(\d{1,2})[.:](\d{2})$/.exec(hhmm.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  const t = startOfSiteDay(now, displayTimeZone()).getTime() + h * 3_600_000 + min * 60_000
  return new Date(t <= now.getTime() ? t + DAY_MS : t)
}

/** "14.30" (hari ini), "besok 06.00", atau "12 Nov 06.00". Kata "besok" diterjemahkan pemanggil. */
export function etaParts(
  eta: Date | string,
  now: Date,
): { day: 'today' | 'tomorrow' | 'other'; text: string } {
  const at = new Date(eta)
  const d = siteDate(at, displayTimeZone())
  const today = siteDate(now, displayTimeZone())
  if (d === today) return { day: 'today', text: fmtTime(at) }
  if (d === plusDays(today, 1)) return { day: 'tomorrow', text: fmtTime(at) }
  return { day: 'other', text: `${fmtDateShort(at)} ${fmtTime(at)}` }
}
