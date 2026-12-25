/**
 * Format angka, waktu, dan satuan. Semua tampilan angka lewat sini.
 * Default id-ID: ribuan pakai titik, desimal pakai koma. Lihat docs/03-domain-mining.md bagian 9.
 * Mode Inggris: `12,500 BCM`, `0.78 L/BCM`, jam `10:42`, satuan `km/h`, `min`, `sec`.
 */
export type Locale = 'id' | 'en'

let resolveLocale: () => Locale = () => 'id'

/** Sumber bahasa aktif. Dipasang web (klien: nilai cookie, server: per request). Worker tetap id. */
export function setLocaleResolver(fn: () => Locale): void {
  resolveLocale = fn
}

export function currentLocale(): Locale {
  return resolveLocale()
}

export const LOCALE = 'id-ID'
const NUMBER_LOCALE: Record<Locale, string> = { id: LOCALE, en: 'en-US' }
const DATE_LOCALE: Record<Locale, string> = { id: LOCALE, en: 'en-GB' }
/** Zona waktu site profil bawaan (bka, WITA). Dipakai sampai proses memasang zona profil aktif. */
export const DEFAULT_SITE_TZ = 'Asia/Makassar'
const TZ_LABELS: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
}

// globalThis: Next bisa memuat modul ini lebih dari sekali dalam satu proses (sama dengan jadwal shift)
type TzHolder = typeof globalThis & { __fmsSiteTz?: string }

// Sengaja bukan globalThis: komponen klien saat SSR memakai salinan modul ini sendiri dan berjalan di luar konteks
// request, jadi resolver server tidak boleh sampai ke sana (di web jam komponen klien menunggu `useMounted()`).
let resolveSiteTz: (() => string) | null = null

/**
 * Zona waktu operasi site dari profil aktif (`site.json > site.timezone`). Dipasang sekali per proses saat
 * profil dimuat (`applySiteProfile` di @fms/db; browser lewat `SiteTimeZoneSync`). Semua jam, tanggal, jam
 * shift, dan hari kalender laporan pakai zona ini, tanpa konversi (meeting 11 Des).
 */
export function setSiteTimeZone(tz: string): void {
  ;(globalThis as TzHolder).__fmsSiteTz = tz
}

export function siteTimeZone(): string {
  return resolveSiteTz?.() ?? (globalThis as TzHolder).__fmsSiteTz ?? DEFAULT_SITE_TZ
}

/** Zona per request (web multi site). null = balik ke `setSiteTimeZone` (worker, simulator, browser, tes). */
export function setSiteTimeZoneResolver(r: (() => string) | null): void {
  resolveSiteTz = r
}

/** Label zona: `WITA`, `WIB`, `WIT`. Default zona site aktif. */
export function tzLabel(tz: string = siteTimeZone()): string {
  return TZ_LABELS[tz] ?? tz
}

const numberFormatters = new Map<string, Intl.NumberFormat>()

function nf(min: number, max: number, style: 'decimal' | 'percent' = 'decimal'): Intl.NumberFormat {
  const locale = currentLocale()
  const key = `${locale}:${style}:${min}:${max}`
  let f = numberFormatters.get(key)
  if (!f) {
    f = new Intl.NumberFormat(NUMBER_LOCALE[locale], {
      style,
      minimumFractionDigits: min,
      maximumFractionDigits: max,
    })
    numberFormatters.set(key, f)
  }
  return f
}

/** Nama satuan sesuai bahasa aktif: `km/jam` jadi `km/h`, `mnt` jadi `min`. */
export function localUnit(unit: string): string {
  if (currentLocale() === 'id') return unit
  return unit
    .replace(/\/jam\b/g, '/h')
    .replace(/\bjam\b/g, 'h')
    .replace(/\bmnt\b/g, 'min')
    .replace(/\bdtk\b/g, 'sec')
    .replace(/\brit\b/g, 'trip')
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

/**
 * Standar ketik HM (horse meter) di semua bahasa: angka tanpa pemisah ribuan, desimal pakai koma,
 * maksimal 1 angka di belakang koma (`12345,6`). Selain itu null.
 */
export function parseHm(s: string): number | null {
  const t = s.replace(/\s+/g, '')
  if (!/^\d+(,\d)?$/.test(t)) return null
  return Number(t.replace(',', '.'))
}

/** HM dalam format ketik yang sama dengan `parseHm`: 15780.2 jadi `15780,2`. */
export function fmtHmInput(n: number): string {
  return n.toFixed(1).replace('.', ',')
}

/** Angka dengan satuan: `12.500 BCM`, `1.120 ton`, `52 L/jam`. */
export function fmtQty(n: number | null | undefined, unit: string, decimals = 0): string {
  return isNum(n) ? `${fmtNumber(n, decimals)} ${localUnit(unit)}` : EMPTY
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

/** Chainage jalan: `STA 1+250` (km + meter, sama di semua bahasa). */
export function formatSta(m: number): string {
  const v = Math.max(0, Math.round(m))
  return `STA ${Math.floor(v / 1000)}+${String(v % 1000).padStart(3, '0')}`
}

/** Offset STA tiap `step` m dari 0 sampai `lengthM` (termasuk ujung kalau pas). */
export function staOffsets(lengthM: number, step = 50): number[] {
  const out: number[] = []
  for (let m = 0; m <= lengthM + 1e-6; m += step) out.push(m)
  return out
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
  const [dtk, mnt, j] = currentLocale() === 'en' ? ['sec', 'min', 'h'] : ['dtk', 'mnt', 'j']
  if (s < 60) return `${s} ${dtk}`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} ${j} ${String(m).padStart(2, '0')} ${mnt}`
  return sec > 0 ? `${m} ${mnt} ${sec} ${dtk}` : `${m} ${mnt}`
}

const DATE_OPTIONS = {
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  timeSec: { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' },
  date: { day: 'numeric', month: 'short', year: 'numeric' },
  dateShort: { day: 'numeric', month: 'short' },
  monthYear: { month: 'short', year: 'numeric' },
  weekday: { weekday: 'long' },
  month: { month: 'long', year: 'numeric' },
} satisfies Record<string, Intl.DateTimeFormatOptions>

const dateFormatters = new Map<string, Intl.DateTimeFormat>()

function df(kind: keyof typeof DATE_OPTIONS): Intl.DateTimeFormat {
  const locale = currentLocale()
  const tz = siteTimeZone()
  const key = `${locale}:${tz}:${kind}`
  let f = dateFormatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(DATE_LOCALE[locale], { ...DATE_OPTIONS[kind], timeZone: tz })
    dateFormatters.set(key, f)
  }
  return f
}

function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d)
}

/** Jam di zona tampilan: `10.42` */
export function fmtTime(d: Date | string | number): string {
  return df('time').format(toDate(d))
}

/** Jam zona tampilan dengan detik: `10.42.07` */
export function fmtTimeSec(d: Date | string | number): string {
  return df('timeSec').format(toDate(d))
}

/** Tanggal: `5 Nov 2026` */
export function fmtDate(d: Date | string | number): string {
  return df('date').format(toDate(d))
}

/** Tanggal pendek tanpa tahun: `5 Nov` */
export function fmtDateShort(d: Date | string | number): string {
  return df('dateShort').format(toDate(d))
}

/** Bulan dan tahun: `Nov 2026` */
export function fmtMonthYear(d: Date | string | number): string {
  return df('monthYear').format(toDate(d))
}

/** Nama hari (zona tampilan): `Minggu` / `Sunday` */
export function fmtWeekday(d: Date | string | number): string {
  return df('weekday').format(toDate(d))
}

/** Bulan + tahun: `November 2026` */
export function fmtMonth(d: Date | string | number): string {
  return df('month').format(toDate(d))
}

/** Hari + tanggal pendek: `Sabtu 7 Nov` */
export function fmtWeekdayDate(d: Date | string | number): string {
  return `${fmtWeekday(d)} ${fmtDateShort(d)}`
}

/** Jam dinding `HH:MM` (mis. jam mulai shift) ikut bahasa: `07.30` (id) / `07:30` (en) */
export function fmtClock(hhmm: string): string {
  return currentLocale() === 'id' ? hhmm.replace(':', '.') : hhmm
}

const listFormatters = new Map<Locale, Intl.ListFormat>()

/** Daftar dengan kata sambung bahasa aktif: `BBM, Kamera, dan Playback`. */
export function fmtList(items: readonly string[]): string {
  const locale = currentLocale()
  let f = listFormatters.get(locale)
  if (!f) {
    f = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' })
    listFormatters.set(locale, f)
  }
  return f.format(items)
}

/** `5 Nov 2026 10.42` */
export function fmtDateTime(d: Date | string | number): string {
  return `${fmtDate(d)} ${fmtTime(d)}`
}

/** `5 Nov 2026 10.42.07` (waktu kejadian; laporan tetap pakai `fmtDateTime`) */
export function fmtDateTimeSec(d: Date | string | number): string {
  return `${fmtDate(d)} ${fmtTimeSec(d)}`
}
