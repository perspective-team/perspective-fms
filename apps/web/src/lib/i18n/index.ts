import { currentLocale, type Locale, setLocaleResolver } from '@fms/domain'
import { EN, EN_DATA, EN_PATTERNS } from './en'

export type { Locale }
/**
 * Kamus dua bahasa tanpa library. Teks Indonesia di kode jadi kunci, `en.ts` memetakannya ke Inggris.
 * Teks yang belum ada di kamus tampil apa adanya (Indonesia). `{0}`, `{1}` diisi dari argumen.
 */
export { currentLocale }
export const LOCALES: Locale[] = ['id', 'en']
export const DEFAULT_LOCALE: Locale = 'id'
export const LOCALE_COOKIE = 'fms_lang'

export function parseLocale(value: string | null | undefined): Locale {
  return value === 'en' ? 'en' : DEFAULT_LOCALE
}

/** Baca bahasa dari header `Cookie` mentah (route handler & proxy). */
export function localeFromCookieHeader(header: string | null | undefined): Locale {
  const m = header?.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`))
  return parseLocale(m?.[1])
}

type Arg = unknown

/**
 * Kunci berkonteks untuk kata Indonesia yang artinya beda (homonim): `'Kembali|nav'` tampil "Kembali" di bahasa
 * Indonesia, Inggrisnya diambil dari kunci lengkap (`Back`), terpisah dari `'Kembali'` (fase trip, "Returning").
 */
const CONTEXT_SUFFIX = /\|[a-z]+$/

export function translate(locale: Locale, text: string, ...args: Arg[]): string {
  const base = text.replace(CONTEXT_SUFFIX, '')
  const out = locale === 'en' ? (EN[text] ?? base) : base
  if (args.length === 0) return out
  return out.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? ''))
}

/** Terjemahkan teks ke bahasa aktif. Panggil saat render/aksi, bukan saat modul dimuat. */
export function tr(text: string, ...args: Arg[]): string {
  return translate(currentLocale(), text, ...args)
}

function isPlain(v: object): boolean {
  const proto = Object.getPrototypeOf(v)
  return Array.isArray(v) || proto === Object.prototype || proto === null
}

/**
 * Bungkus konstanta tingkat modul (peta label, daftar opsi) supaya string-nya diterjemahkan saat dibaca,
 * bukan saat modul dimuat. Bentuk & tipenya tetap sama, cuma nilai yang ada di kamus yang berubah.
 */
export function localized<T>(value: T): T {
  if (typeof value !== 'object' || value === null || !isPlain(value)) return value
  return new Proxy(value as object, {
    get(target, key, receiver) {
      const v = Reflect.get(target, key, receiver)
      if (typeof v === 'string') return tr(v)
      if (typeof v === 'object' && v !== null) return localized(v)
      return v
    },
  }) as T
}

/**
 * Terjemahan teks yang datang sebagai data (judul alert dari worker, label lokasi, kategori, pesan cepat).
 * Hanya cocok penuh dengan `EN_DATA` atau pola `EN_PATTERNS`. Nama tempat dan teks bebas operator tetap.
 */
export function translateData(text: string): string {
  const hit = dataCache.get(text)
  if (hit !== undefined) return hit
  const out = translateUncached(text)
  // teks live (ID unit, status, lokasi) berulang tiap detik; batasi supaya teks bebas tidak menumpuk
  if (dataCache.size > 5000) dataCache.clear()
  dataCache.set(text, out)
  return out
}

const dataCache = new Map<string, string>()

function translateUncached(text: string): string {
  const exact = EN_DATA[text]
  if (exact !== undefined) return exact
  for (const [re, to] of EN_PATTERNS) {
    if (re.test(text)) return text.replace(re, to as string)
  }
  return text
}

/** Sama dengan `translateData`, tapi menghormati bahasa aktif. Untuk data yang dirangkai jadi kalimat di server. */
export function trData(text: string): string {
  return currentLocale() === 'en' ? translateData(text) : text
}

function walk(value: unknown): unknown {
  if (typeof value === 'string') return translateData(value)
  if (Array.isArray(value)) return value.map(walk)
  if (typeof value === 'object' && value !== null) {
    if (!isPlain(value)) return value
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = walk(v)
    return out
  }
  return value
}

/** Terjemahkan seluruh isi payload API/SSE di pintu masuk klien. Mode Indonesia langsung lewat. */
export function localizeData<T>(value: T): T {
  return currentLocale() === 'en' ? (walk(value) as T) : value
}

/** Dipanggil `Providers` saat render, sebelum anak-anaknya dirender. Server memasang sumbernya di `server/i18n.ts`. */
export function setActiveLocale(locale: Locale): void {
  setLocaleResolver(() => locale)
}
