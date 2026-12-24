/** Koneksi per site (`fms_site_<id>`) dan koneksi core (`fms_core`) ke satu database `fms_app`. */
import { SITE_ID_RE } from '@fms/shared'
import { type CreateDbOptions, createDb, type Db } from './client'

/** Alamat database untuk satu akun. Kosong di `.env` sama dengan tidak diisi. */
export function dbUrl(
  user: string,
  password: string,
  env: NodeJS.ProcessEnv,
  database = env.FMS_DB_NAME || 'fms_app',
): string {
  const host = env.FMS_DB_HOST || 'localhost'
  const port = env.FMS_DB_PORT || env.POSTGRES_PORT || '5433'
  return `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}?sslmode=disable`
}

export function siteDbUrl(siteId: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!SITE_ID_RE.test(siteId)) throw new Error(`Id site tidak sah: '${siteId}'`)
  const key = `FMS_DB_PASSWORD_${siteId.toUpperCase()}`
  // FMS_DB_PASSWORD milik site aktif saja: jangan dipakai untuk masuk sebagai site lain
  const password = env[key] || (env.FMS_SITE === siteId ? env.FMS_DB_PASSWORD : undefined)
  if (!password)
    throw new Error(
      `${key} belum ada di .env. Jalankan \`make infra\` atau \`make site-add SITE=${siteId}\`.`,
    )
  return dbUrl(`fms_site_${siteId}`, password, env)
}

export function coreDbUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.FMS_DB_PASSWORD_CORE)
    throw new Error('FMS_DB_PASSWORD_CORE belum ada di .env. Jalankan `make infra`.')
  return dbUrl('fms_core', env.FMS_DB_PASSWORD_CORE, env)
}

// globalThis: Next dan hot reload bisa memuat modul ini lebih dari sekali dalam satu proses
const holder = globalThis as typeof globalThis & { __fmsDbPools?: Map<string, Db> }

function pool(account: string, open: () => Db): Db {
  holder.__fmsDbPools ??= new Map()
  const pools = holder.__fmsDbPools
  let sql = pools.get(account)
  if (!sql) {
    sql = open()
    pools.set(account, sql)
  }
  return sql
}

/** Satu pool per site per proses. `opts` cuma berlaku di panggilan pertama. */
export function siteDb(siteId: string, opts: CreateDbOptions = {}): Db {
  return pool(`fms_site_${siteId}`, () => createDb(siteDbUrl(siteId), opts))
}

/** Satu pool ke schema core per proses. `opts` cuma berlaku di panggilan pertama. */
export function coreDb(opts: CreateDbOptions = {}): Db {
  return pool('fms_core', () => createDb(coreDbUrl(), { max: 5, ...opts }))
}

/** Pool site aktif (`FMS_SITE`). */
export function getDb(opts: CreateDbOptions = {}): Db {
  const site = process.env.FMS_SITE
  if (!site) throw new Error('FMS_SITE belum diisi di .env. Jalankan `make infra`.')
  return siteDb(site, opts)
}

export async function closeAllDb(): Promise<void> {
  const pools = [...(holder.__fmsDbPools?.values() ?? [])]
  holder.__fmsDbPools?.clear()
  await Promise.all(pools.map((sql) => sql.end({ timeout: 5 })))
}
