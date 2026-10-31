/**
 * Format angka, waktu, dan satuan untuk locale id-ID. Semua tampilan angka lewat sini.
 * Ribuan pakai titik, desimal pakai koma. Lihat docs/03-domain-mining.md bagian 9.
 */
export const LOCALE = 'id-ID'
export const SITE_TZ = 'Asia/Makassar'
export const TZ_LABEL = 'WITA'

const numberFormatters = new Map<string, Intl.NumberFormat>()

function nf(min: number, max: number, style: 'decimal' | 'percent' = 'decimal'): Intl.NumberFormat {
  const key = `${style}:${min}:${max}`
  let f = numberFormatters.get(key)
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, { style, minimumFractionDigits: min, maximumFractionDigits: max })
    numberFormatters.set(key, f)
  }
  return f
}

/** Tanda kosong untuk nilai yang belum ada. Bukan dash panjang. */
export const EMPTY = '-'

function isNum(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

/** `12500` jadi `12.500`. `decimals` tetap (default 0). */
export function fmtNumber(n: number | null | undefined, decimals = 0): string {
  return isNum(n) ? nf(decimals, decimals).format(n) : EMPTY
}

/** Angka dengan satuan: `12.500 BCM`, `1.120 ton`, `52 L/jam`. */
export function fmtQty(n: number | null | undefined, unit: string, decimals = 0): string {
  return isNum(n) ? `${fmtNumber(n, decimals)} ${unit}` : EMPTY
}

/** Rasio dua desimal: `0,78 L/BCM`. */
export function fmtRatio(n: number | null | undefined, unit: string, decimals = 2): string {
  return fmtQty(n, unit, decimals)
}

/** Fraksi 0..1 jadi persen: `92%` (kartu KPI) atau `91,6%` (tabel, decimals=1). */
export function fmtPct(fraction: number | null | undefined, decimals = 0): string {
  return isNum(fraction) ? nf(decimals, decimals, 'percent').format(fraction) : EMPTY
}

/** `KM 5,0` */
export function fmtKm(km: number | null | undefined): string {
  return isNum(km) ? `KM ${fmtNumber(Math.round(km * 10) / 10, 1)}` : EMPTY
}

/** `32 km/jam` */
export function fmtSpeed(kmh: number | null | undefined): string {
  return fmtQty(isNum(kmh) ? Math.round(kmh) : kmh, 'km/jam')
}

/** Jarak: di bawah 1 km pakai meter dibulatkan 10 m (`600 m`), di atas pakai km (`1,2 km`). */
export function fmtDistance(meters: number | null | undefined): string {
  if (!isNum(meters)) return EMPTY
  if (meters < 1000) return `${fmtNumber(Math.round(meters / 10) * 10)} m`
  return `${fmtNumber(meters / 1000, 1)} km`
}

/** Menit desimal untuk tabel: `6,5 mnt`. */
export function fmtMinutes(minutes: number | null | undefined, decimals = 1): string {
  return fmtQty(minutes, 'mnt', decimals)
}

/** Durasi dari detik: `45 dtk`, `6 mnt 30 dtk`, `2 j 05 mnt`. */
export function fmtDuration(seconds: number | null | undefined): string {
  if (!isNum(seconds)) return EMPTY
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} dtk`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} j ${String(m).padStart(2, '0')} mnt`
  return sec > 0 ? `${m} mnt ${sec} dtk` : `${m} mnt`
}

const timeFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: SITE_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const timeSecFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: SITE_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const dateFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: SITE_TZ,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const dateShortFmt = new Intl.DateTimeFormat(LOCALE, { timeZone: SITE_TZ, day: 'numeric', month: 'short' })

function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d)
}

/** Jam WITA: `10.42` */
export function fmtTime(d: Date | string | number): string {
  return timeFmt.format(toDate(d))
}

/** Jam WITA dengan detik: `10.42.07` */
export function fmtTimeSec(d: Date | string | number): string {
  return timeSecFmt.format(toDate(d))
}

/** Tanggal: `5 Nov 2026` */
export function fmtDate(d: Date | string | number): string {
  return dateFmt.format(toDate(d))
}

/** Tanggal pendek tanpa tahun: `5 Nov` */
export function fmtDateShort(d: Date | string | number): string {
  return dateShortFmt.format(toDate(d))
}

/** `5 Nov 2026 10.42` */
export function fmtDateTime(d: Date | string | number): string {
  return `${fmtDate(d)} ${fmtTime(d)}`
}
