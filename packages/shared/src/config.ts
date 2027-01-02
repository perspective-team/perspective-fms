/**
 * Loader file konfigurasi & master data dari folder `data/`. Hanya untuk server (pakai fs).
 * Path dicari naik dari cwd sampai ketemu, supaya jalan dari root repo, dari `apps/*`, maupun di Docker.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'
import { type SiteConfig, siteConfigSchema } from './site-config'
import {
  DEFAULT_SITE_PROFILE,
  SITE_PROFILE_DIRS,
  type SiteProfileId,
  siteProfileIdSchema,
} from './site-profile'

const cache = new Map<string, unknown>()

/** Cari path relatif terhadap root repo (folder yang punya `data/master/site.json`). */
export function resolveRepoPath(relPath: string): string {
  if (isAbsolute(relPath)) return relPath
  const fromEnv = process.env.FMS_ROOT
  if (fromEnv) return resolve(fromEnv, relPath)
  let dir = process.cwd()
  for (;;) {
    if (existsSync(join(dir, 'data', 'master', 'site.json'))) return resolve(dir, relPath)
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error(
    `Folder data tidak ketemu dari ${process.cwd()}. Jalankan dari dalam repo atau set FMS_ROOT ke root repo.`,
  )
}

/** Isi mentah file di repo (gambar peta dan sejenisnya). Sengaja di sini, bukan di apps/web: baca file dengan path
 * dinamis di kode Next membuat Turbopack dev memantau seluruh repo dan me-reload halaman terus. */
export function readRepoFile(relPath: string): Buffer {
  return readFileSync(resolveRepoPath(relPath))
}

export function readJsonFile<T = unknown>(relPath: string): T {
  const full = resolveRepoPath(relPath)
  const hit = cache.get(full)
  if (hit !== undefined) return hit as T
  const value = JSON.parse(readFileSync(full, 'utf8')) as T
  cache.set(full, value)
  return value
}

export function readValidated<S extends z.ZodType>(relPath: string, schema: S): z.infer<S> {
  const raw = readJsonFile(relPath)
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`Isi ${relPath} tidak valid: ${parsed.error.message}`)
  }
  return parsed.data
}

// globalThis: Next bisa memuat modul ini lebih dari sekali dalam satu proses
type ProfileHolder = typeof globalThis & {
  __fmsSiteProfile?: SiteProfileId
  __fmsSiteProfileResolver?: (() => SiteProfileId) | null
}

/**
 * Pasang profil site proses ini. Seed, worker, dan simulator memasang site di `FMS_SITE` saat start, lewat
 * `applySiteProfile` di @fms/db yang juga memasang zona waktu site. Web memakai `setSiteProfileResolver`.
 */
export function setActiveSiteProfile(id: SiteProfileId): void {
  ;(globalThis as ProfileHolder).__fmsSiteProfile = id
}

export function activeSiteProfile(): SiteProfileId {
  const g = globalThis as ProfileHolder
  return g.__fmsSiteProfileResolver?.() ?? g.__fmsSiteProfile ?? DEFAULT_SITE_PROFILE
}

/** Profil per request (web multi site). null = balik ke `setActiveSiteProfile`. */
export function setSiteProfileResolver(r: (() => SiteProfileId) | null): void {
  ;(globalThis as ProfileHolder).__fmsSiteProfileResolver = r
}

/**
 * Site proses satu site (worker, simulator, mapconv, seed). Tanpa bawaan: salah site atau salah nomor Redis
 * berarti menimpa data site lain.
 */
export function processSite(env: NodeJS.ProcessEnv = process.env): { id: SiteProfileId; redisDb: number } {
  const id = siteProfileIdSchema.safeParse(env.FMS_SITE?.trim())
  const redisDb = env.FMS_REDIS_DB?.trim() ?? ''
  if (!id.success || !/^([1-9]|1[0-5])$/.test(redisDb)) {
    throw new Error(
      `FMS_SITE "${env.FMS_SITE ?? ''}" atau FMS_REDIS_DB "${redisDb}" tidak sah (nomor Redis 1 sampai 15). Jalankan lewat make site-up SITE=<id> atau make dev.`,
    )
  }
  return { id: id.data, redisDb: Number(redisDb) }
}

/**
 * Site di env `GPS_ONLY_SITES` (id dipisah koma) cuma berisi unit ber-GPS asli: seed tidak membuat unit demo dan
 * histori, simulator site itu tidak berjalan. Site lain di server yang sama tidak terpengaruh.
 */
export function gpsOnlySite(siteId: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.GPS_ONLY_SITES ?? '').split(',').some((s) => s.trim() === siteId)
}

/** Data site khusus GPS (`data/profiles/gps/README.md`). */
const GPS_PROFILE_DIR = 'data/profiles/gps'

/** Profil kalau database belum punya baris `site_profile` (site terdaftar yang belum di-seed): site aktif. */
export function fallbackSiteProfile(): SiteProfileId {
  const p = siteProfileIdSchema.safeParse(process.env.FMS_SITE?.trim())
  return p.success ? p.data : DEFAULT_SITE_PROFILE
}

/**
 * Path relatif file `name` di folder `kind` profil (default profil aktif). Kalau file itu tidak ada di folder
 * profil, dipakai file profil bawaan (`bka`), jadi profil baru cukup berisi file yang berbeda.
 * Site di `GPS_ONLY_SITES` memakai peta dan site.json tes GPS Jabodetabek lebih dulu.
 */
export function profilePath(
  kind: 'master' | 'site',
  name: string,
  id: SiteProfileId = activeSiteProfile(),
): string {
  if (gpsOnlySite(id)) {
    const gps = `${GPS_PROFILE_DIR}/${kind}/${name}`
    if (existsSync(resolveRepoPath(gps))) return gps
  }
  const own = `${SITE_PROFILE_DIRS[id][kind]}/${name}`
  if (id === DEFAULT_SITE_PROFILE || existsSync(resolveRepoPath(own))) return own
  return `${SITE_PROFILE_DIRS[DEFAULT_SITE_PROFILE][kind]}/${name}`
}

/**
 * `site.json` profil (default profil aktif). Env lama `SITE_CONFIG_PATH` sengaja tidak dibaca lagi: isinya
 * selalu file bka, jadi akan menimpa profil wbn.
 */
export function loadSiteConfig(id?: SiteProfileId): SiteConfig {
  return readValidated(profilePath('master', 'site.json', id), siteConfigSchema)
}

/**
 * Folder peta dasar upload (`uploads/`, `tiles/`, `tmp/`). Docker: `SITE_MAPS_DIR=/data/site-maps` (volume
 * `site_maps`). Kosong (develop di laptop) = `data/local/site-maps` di root repo, yang di-mount ke mapconv.
 * Tiap site punya subfolder sendiri (`<dir>/wbn`, `<dir>/mbma`) dan tidak ada jalan mundur ke folder akar: mapconv
 * menghapus file yang tidak punya baris di schema site-nya, jadi folder yang salah berarti file site lain hilang.
 */
export function siteMapsDir(siteId: string): string {
  return `${process.env.SITE_MAPS_DIR || resolveRepoPath('data/local/site-maps')}/${siteId}`
}

/** Kosongkan cache (dipakai test dan reset demo). */
export function clearConfigCache(): void {
  cache.clear()
}

/**
 * Muat `.env` di root repo ke `process.env` (tanpa menimpa variabel yang sudah ada).
 * Dipakai worker, simulator, seed, dan next.config supaya satu file .env untuk semua app.
 */
export function loadRootEnv(): void {
  let envPath: string
  try {
    envPath = resolveRepoPath('.env')
  } catch {
    return
  }
  if (!existsSync(envPath)) return
  const before = { ...process.env }
  process.loadEnvFile(envPath)
  for (const [k, v] of Object.entries(before)) process.env[k] = v
}

// ---------------------------------------------------------------------------------------------- merek (brand)

const logoSchema = z.object({ on_dark: z.string(), on_light: z.string(), ratio: z.number().positive() })

/** `data/brands/<id>/brand.json`: nama dan logo yang tampil di web (lihat data/brands/README.md). */
export const brandSchema = z.object({
  id: z.string(),
  name: z.string(),
  short: z.string(),
  mark: logoSchema,
  logo: logoSchema,
  full: logoSchema,
  favicon: z.string(),
  app_icon: z.string(),
  /**
   * Animasi pembuka di halaman login dan tablet, sekali per tab browser (`kind` = komponen di
   * apps/web/src/components/brand/intros). Kosong = tanpa animasi (BTP).
   */
  intro: z.object({ kind: z.string(), colors: z.record(z.string(), z.string()).default({}) }).optional(),
})
export type Brand = z.infer<typeof brandSchema>

export const DEFAULT_BRAND = 'btp'
const BRAND_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

const brandDir = (id: string) => `data/brands/${id}`

/**
 * Merek aktif: env `FMS_BRAND` (satu server, semua site), selain itu `btp`.
 * Folder yang tidak ada atau nama yang tidak sah jatuh ke `btp`, supaya salah ketik tidak membuat web mogok.
 */
export function activeBrandId(): string {
  const id = process.env.FMS_BRAND?.trim()
  if (id && BRAND_ID_RE.test(id) && existsSync(resolveRepoPath(`${brandDir(id)}/brand.json`))) return id
  return DEFAULT_BRAND
}

export function loadBrand(id: string = activeBrandId()): Brand {
  return readValidated(`${brandDir(id)}/brand.json`, brandSchema)
}

/** Path file merek `name` kalau disebut di brand.json merek aktif, selain itu null (daftar file tetap). */
export function brandFilePath(name: string, brand: Brand = loadBrand()): string | null {
  const files = new Set(
    [brand.mark, brand.logo, brand.full]
      .flatMap((l) => [l.on_dark, l.on_light])
      .concat(brand.favicon, brand.app_icon),
  )
  return files.has(name) ? `${brandDir(brand.id)}/${name}` : null
}
