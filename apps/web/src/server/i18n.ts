import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { type Locale, setLocaleResolver } from '@fms/domain'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { DEFAULT_LOCALE, LOCALE_COOKIE, parseLocale, translate } from '@/lib/i18n'

/** Bahasa per request di server: route handler lewat `runWithLocale`, server component lewat `applyRequestLocale`. */
// Satu store untuk seluruh proses: Next bisa memuat modul ini lebih dari sekali (per route), sedangkan
// resolver di @fms/domain cuma satu. Tanpa ini route lain membaca store kosong dan jatuh ke Indonesia.
const holder = globalThis as typeof globalThis & {
  __fmsLocaleStore?: AsyncLocalStorage<Locale>
  __fmsPageLocale?: () => { locale: Locale | null }
}
holder.__fmsLocaleStore ??= new AsyncLocalStorage<Locale>()
const requestStore = holder.__fmsLocaleStore
holder.__fmsPageLocale ??= cache((): { locale: Locale | null } => ({ locale: null }))
const pageLocale = holder.__fmsPageLocale

setLocaleResolver(() => requestStore.getStore() ?? pageLocale().locale ?? DEFAULT_LOCALE)

export function runWithLocale<T>(locale: Locale, fn: () => T): T {
  return requestStore.run(locale, fn)
}

export async function requestLocale(): Promise<Locale> {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value)
}

/** Panggil di awal server component yang menampilkan teks supaya `tr()` memakai bahasa request ini. */
export async function applyRequestLocale(): Promise<Locale> {
  const locale = await requestLocale()
  pageLocale().locale = locale
  return locale
}

/** Judul tab per halaman: `export const generateMetadata = pageTitle('Kamera')`. */
export function pageTitle(title: string) {
  return async (): Promise<Metadata> => ({ title: translate(await requestLocale(), title) })
}
