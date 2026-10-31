/**
 * Loader file konfigurasi & master data dari folder `data/`. Hanya untuk server (pakai fs).
 * Path dicari naik dari cwd sampai ketemu, supaya jalan dari root repo, dari `apps/*`, maupun di Docker.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { z } from 'zod'
import { type SiteConfig, siteConfigSchema } from './site-config'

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

export function loadSiteConfig(): SiteConfig {
  const path = process.env.SITE_CONFIG_PATH ?? 'data/master/site.json'
  return readValidated(path, siteConfigSchema)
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
