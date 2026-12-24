import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { listSites, type SiteRow } from '@fms/db'
import { setSiteTimeZoneResolver } from '@fms/domain'
import type { SiteProfileId } from '@fms/shared'
import { loadSiteConfig, setSiteProfileResolver } from '@fms/shared/config'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { core } from './core-db'
import { logger } from './logger'

export type SiteCtx = { id: string; name: string; redisDb: number }

/** Daftar site dibaca ulang dari `core.site` paling lama tiap 10 detik. */
const SITES_TTL_MS = 10_000

// globalThis: Next bisa memuat modul ini lebih dari sekali dalam satu proses (sama dengan server/i18n.ts)
const holder = globalThis as typeof globalThis & {
  __fmsSiteStore?: AsyncLocalStorage<SiteCtx>
  __fmsPageSite?: () => { site: SiteCtx | null }
  __fmsPerSite?: Map<string, unknown>
  __fmsSites?: { at: number; rows: Promise<SiteRow[]> } | null
  __fmsLastSites?: SiteRow[]
}
holder.__fmsSiteStore ??= new AsyncLocalStorage<SiteCtx>()
const siteStore = holder.__fmsSiteStore
holder.__fmsPageSite ??= cache((): { site: SiteCtx | null } => ({ site: null }))
const pageSite = holder.__fmsPageSite
holder.__fmsPerSite ??= new Map()
const values = holder.__fmsPerSite

/** Jalankan `fn` (dan semua yang ditunggunya) untuk satu site: route handler. */
export function runWithSite<T>(site: SiteCtx, fn: () => T): T {
  return siteStore.run(site, fn)
}

/** Site yang sedang dikerjakan. Tanpa bawaan: site yang salah berarti membuka data pelanggan lain. */
export function currentSite(): SiteCtx {
  const site = siteStore.getStore() ?? pageSite().site
  if (!site)
    throw new Error(
      'Konteks site kosong. Route harus lewat handle() atau runWithSite(), server component lewat applyRequestSite().',
    )
  return site
}

/** Satu nilai per site per proses, dibuat saat pertama dipakai. */
export function perSite<T>(name: string, init: () => T): () => T {
  return () => {
    const key = `${currentSite().id}:${name}`
    if (!values.has(key)) values.set(key, init())
    return values.get(key) as T
  }
}

/** Semua site di `core.site`, termasuk yang nonaktif. Gagal dimuat ulang: daftar terakhir. */
export async function sites(): Promise<SiteRow[]> {
  const hit = holder.__fmsSites
  if (hit && Date.now() - hit.at < SITES_TTL_MS) return hit.rows
  const next: NonNullable<typeof hit> = {
    at: Date.now(),
    rows: listSites(core()).then(
      (rows) => {
        holder.__fmsLastSites = rows
        return rows
      },
      (err) => {
        // kegagalan tidak disimpan: request berikutnya mencoba lagi
        if (holder.__fmsSites === next) holder.__fmsSites = null
        if (!holder.__fmsLastSites) throw err
        logger.warn({ err }, 'daftar site gagal dimuat ulang, pakai daftar terakhir')
        return holder.__fmsLastSites
      },
    ),
  }
  holder.__fmsSites = next
  return next.rows
}

/** Id ini ada di daftar `core.site` yang terakhir dimuat (`requestSite` selalu memuatnya lebih dulu). */
export function isListedSite(id: string): boolean {
  return holder.__fmsLastSites?.some((s) => s.id === id) ?? false
}

/** Site aktif dengan id ini, dari daftar site yang di-cache 10 detik. */
export async function findSite(id: string): Promise<SiteCtx | null> {
  const s = (await sites()).find((r) => r.id === id && r.isActive)
  return s ? { id: s.id, name: s.name, redisDb: s.redisDb } : null
}

/** Header internal dari `proxy.ts`. Kiriman klien dibuang di sana. */
export const SITE_HEADER = 'x-fms-site'

/** Request tanpa site yang sah. Jadi 404 di `toErrorResponse` dan `applyRequestSite`. */
export class SiteNotFoundError extends Error {}

/** Site untuk request ini, dari header `x-fms-site`. Tanpa bawaan. */
export async function requestSite(): Promise<SiteCtx> {
  // dibaca paling dulu supaya halaman selalu dinamis: `next build` berhenti di sini, tidak menyentuh database
  const id = (await headers()).get(SITE_HEADER)
  const site = id ? await findSite(id) : null
  if (!site) throw new SiteNotFoundError(`Site "${id ?? ''}" tidak ada atau nonaktif.`)
  return site
}

/** Panggil di baris pertama server component yang membaca data site. Layout dan page dirender paralel, jadi masing-masing. */
export async function applyRequestSite(): Promise<SiteCtx> {
  const site = await requestSite().catch((err: unknown) => {
    if (err instanceof SiteNotFoundError) notFound()
    throw err
  })
  pageSite().site = site
  return site
}

// id site = id profil (docs: packages/shared/src/site-id.ts)
setSiteProfileResolver(() => currentSite().id as SiteProfileId)
setSiteTimeZoneResolver(perSite('tz', () => loadSiteConfig().site.timezone))
