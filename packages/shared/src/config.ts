/**
 * Loader file konfigurasi & master data dari folder `data/`. Hanya untuk server (pakai fs).
 * Path dicari naik dari cwd sampai ketemu, supaya jalan dari root repo, dari `apps/*`, maupun di Docker.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { z } from 'zod'
import { type SiteConfig, siteConfigSchema } from './site-config'
import { DEFAULT_SITE_PROFILE, SITE_PROFILE_DIRS, type SiteProfileId } from './site-profile'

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
type ProfileHolder = typeof globalThis & { __fmsSiteProfile?: SiteProfileId }

/**
 * Pasang profil site proses ini. Seed memasang dari env/DB sebelum membaca data; worker, simulator, dan web
 * dari DB saat start (lewat `applySiteProfile` di @fms/db, yang juga memasang zona waktu site).
 */
export function setActiveSiteProfile(id: SiteProfileId): void {
  ;(globalThis as ProfileHolder).__fmsSiteProfile = id
}

export function activeSiteProfile(): SiteProfileId {
  return (globalThis as ProfileHolder).__fmsSiteProfile ?? DEFAULT_SITE_PROFILE
}

/**
 * Path relatif file `name` di folder `kind` profil (default profil aktif). Kalau file itu tidak ada di folder
 * profil, dipakai file profil bawaan (`bka`), jadi profil baru cukup berisi file yang berbeda.
 */
export function profilePath(
  kind: 'master' | 'site',
  name: string,
  id: SiteProfileId = activeSiteProfile(),
): string {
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
 * `FMS_SITE` diisi `make site`: tiap site punya subfolder sendiri (`<dir>/wbn`, `<dir>/mbma`), karena mapconv
 * menghapus file yang tidak punya baris di database site aktif. Kosong = folder akar (sebelum ada `make site`).
 */
export function siteMapsDir(): string {
  const base = process.env.SITE_MAPS_DIR || resolveRepoPath('data/local/site-maps')
  const site = process.env.FMS_SITE?.trim()
  return site ? `${base}/${site}` : base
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
