/** Helper tes yang butuh DB sungguhan. Diekspor lewat `@fms/db/test-db`, bukan dari index. */
import { loadRootEnv } from '@fms/shared/config'
import { createDb, type Db, type DbTx } from './client'
import { coreDbUrl, dbUrl, siteDbUrl } from './site-db'

// password akun database cuma ada di .env, dan vitest tidak memuatnya
loadRootEnv()

/** Tes selalu memakai site bka, site aktif apa pun: isinya mengandalkan unit seperti DT-101. */
export const testDbUrl = (): string => siteDbUrl('bka')

/** Alamat sebagai superuser. */
export const adminDbUrl = (database: string): string =>
  dbUrl(
    process.env.POSTGRES_USER || 'fms',
    process.env.POSTGRES_PASSWORD || 'fms_dev_pw',
    process.env,
    database,
  )

/** Dilempar untuk membatalkan transaksi tes. Bukan error sungguhan. */
class RollbackSentinel extends Error {
  constructor() {
    super('rollback')
  }
}

/**
 * Jalankan `fn` di dalam transaksi lalu SELALU dibatalkan, jadi tes tidak meninggalkan data.
 * Nilai balik `fn` diteruskan ke pemanggil, error asli dari `fn` dilempar ulang.
 */
export function withRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return rollback(testDbUrl(), fn)
}

/**
 * Seperti `withRollback`, untuk tes yang menulis fleet, fleet_assignment, geofence, jalan, atau route, atau menghapus
 * material atau unit (cek foreign key-nya mengunci baris fleet). File tes jalan paralel dan mengunci baris yang sama
 * dengan urutan berbeda, jadi transaksinya antre di satu kunci supaya tidak deadlock.
 */
export function withFleetRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    await sql`SELECT pg_advisory_xact_lock(hashtext('test-fleet'))`
    return fn(sql)
  })
}

/**
 * Seperti `withRollback`, untuk kode yang memakai `core()` dan `db()` sekaligus: dua koneksi tidak bisa berada
 * di satu transaksi, jadi dipakai superuser. Izin akun database tidak teruji di sini (`scripts/site-db.test.sh`).
 */
export function withCoreRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return rollback(adminDbUrl(process.env.FMS_DB_NAME || 'fms_app'), async (sql) => {
    await sql`SET LOCAL search_path = bka, public`
    return fn(sql)
  })
}

/** Seperti `withCoreRollback`, memakai akun `fms_core` seperti web: izin yang kurang ketahuan. Tanpa data site. */
export function withCoreRoleRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return rollback(coreDbUrl(), fn)
}

async function rollback<T>(url: string, fn: (sql: Db) => Promise<T>): Promise<T> {
  const sql = createDb(url, { max: 1 })
  try {
    let result: T | undefined
    try {
      await sql.begin(async (tx) => {
        result = await fn(tx as unknown as Db)
        throw new RollbackSentinel()
      })
    } catch (e) {
      if (!(e instanceof RollbackSentinel)) throw e
    }
    return result as T
  } finally {
    await sql.end({ timeout: 5 })
  }
}

/**
 * Kembalikan status aktif fleet dan assignment terbuka dump truck ke kondisi seed, di dalam transaksi tes.
 * E2E meninggalkan fleet buatan (nonaktif, tidak bisa dihapus karena riwayat) dan bisa memindah truk;
 * tes integrasi yang menghitung truk per fleet memanggil ini dulu supaya tidak bergantung urutan jalan.
 */
export async function resetSeedFleetState(sql: Db): Promise<void> {
  const { masterFiles } = await import('@fms/shared/master')
  // cuma baris yang beda dari seed yang disentuh: file tes jalan paralel, mengunci baris yang sama = deadlock
  const seed = masterFiles.fleets()
  await sql`UPDATE fleet SET is_active = false WHERE is_active AND NOT (id = ANY(${seed.map((f) => f.id)}))`
  for (const f of seed)
    await sql`UPDATE fleet SET is_active = ${f.active} WHERE id = ${f.id} AND is_active <> ${f.active}`
  // Cari pengganti excavator yang tertinggal (alur lama, data sebelum fleet dikunci front)
  await sql`UPDATE loader_replacement SET returned_at = now() WHERE returned_at IS NULL`
  await sql`UPDATE fleet SET loader_unit_id = NULL WHERE loader_unit_id IS NOT NULL`
  await sql`UPDATE geofence SET loader_unit_id = NULL WHERE type = 'loading' AND loader_unit_id IS NOT NULL`
  const want = new Map(
    masterFiles
      .units()
      .filter((u) => u.class === 'dump_truck')
      .map((u) => [u.id, u.fleet_id]),
  )
  const open = await sql<{ unitId: string; fleetId: string | null }[]>`
    SELECT unit_id, fleet_id FROM fleet_assignment
    WHERE ended_at IS NULL AND unit_id = ANY(${[...want.keys()]}) ORDER BY unit_id`
  const at = new Date('2026-01-01T00:00:00Z')
  for (const o of open) {
    const w = want.get(o.unitId) ?? null
    if (o.fleetId === w) continue
    await sql`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${o.unitId} AND ended_at IS NULL`
    await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, reason)
              VALUES (${o.unitId}, ${w}, ${at}, 'tes: kondisi seed')`
  }
}

/**
 * Bungkus koneksi transaksi tes supaya kode yang memanggil `db().begin(fn)` tetap jalan:
 * `begin` jadi savepoint di dalam transaksi tes (tetap ikut dibatalkan `withRollback`).
 */
export function asRootDb(tx: Db): Db {
  return new Proxy(tx, {
    get: (t, k, r) =>
      k === 'begin'
        ? (fn: (s: Db) => unknown) => (t as unknown as DbTx).savepoint(fn as never)
        : Reflect.get(t, k, r),
  }) as Db
}

/**
 * True kalau site bka sudah dimigrasi (kolom `operator_session.source` dan `material.kind` ada), terhubung ke core
 * (`app_user` berupa view), dan di-seed. Selain itu false, dan perintah perbaikannya dicetak.
 */
export async function dbReady(): Promise<boolean> {
  let sql: Db | undefined
  let ready = false
  let cause = 'site bka belum lengkap atau belum di-seed'
  try {
    // di dalam try: CI tidak punya password site
    sql = createDb(testDbUrl(), { max: 1 })
    const [row] = await sql<{ ok: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'operator_session' AND column_name = 'source'
      ) AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'material' AND column_name = 'kind'
      ) AND EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('app_user') AND relkind = 'v')
        AND EXISTS (SELECT 1 FROM unit WHERE id = 'DT-101') AS ok`
    ready = row?.ok === true
  } catch (e) {
    // localhost dengan dua alamat: AggregateError tanpa message, cuma code
    const err = e as Error & { code?: string }
    cause = err.message || err.code || String(e)
  } finally {
    await sql?.end({ timeout: 5 }).catch(() => {})
  }
  // di luar CI tes yang butuh database gagal, bukan dilewati
  if (!ready)
    console.warn(
      `Database tes belum siap (${cause})${process.env.CI ? ', tes dilewati' : ''}. Jalankan: make site-add SITE=bka`,
    )
  return ready
}
