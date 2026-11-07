/** Helper tes yang butuh DB sungguhan. Diekspor lewat `@fms/db/test-db`, bukan dari index. */
import { createDb, type Db, type DbTx } from './client'

const DEFAULT_URL = 'postgres://fms:fms_dev_pw@localhost:5433/fms'

const url = () => process.env.DATABASE_URL ?? DEFAULT_URL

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
export async function withRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  const sql = createDb(url(), { max: 1 })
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
  // Cari pengganti excavator yang tertinggal: alat muat fleet dan area muat kembali seed
  await sql`UPDATE loader_replacement SET returned_at = now() WHERE returned_at IS NULL`
  for (const f of seed)
    await sql`UPDATE fleet SET loader_unit_id = ${f.loader_id} WHERE id = ${f.id} AND loader_unit_id <> ${f.loader_id}`
  const { siteFiles } = await import('@fms/shared/master')
  for (const g of siteFiles.geofences().features as { properties: Record<string, unknown> }[]) {
    if (g.properties.type !== 'loading') continue
    const loader = (g.properties.loader_unit_id as string | undefined) ?? null
    await sql`UPDATE geofence SET loader_unit_id = ${loader}
              WHERE id = ${String(g.properties.id)} AND loader_unit_id IS DISTINCT FROM ${loader}`
  }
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
 * True kalau DB lokal sudah dimigrasi dan di-seed (kolom `operator_session.source` dan `material.kind` ada,
 * dan ada unit seed).
 * False kalau tidak bisa konek, atau skema/seed belum ada (mis. CI yang cuma pakai postgres polos).
 */
export async function dbReady(): Promise<boolean> {
  const sql = createDb(url(), { max: 1 })
  try {
    const [row] = await sql<{ ok: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'operator_session' AND column_name = 'source'
      ) AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'material' AND column_name = 'kind'
      ) AND EXISTS (SELECT 1 FROM unit WHERE id = 'DT-101') AS ok`
    return row?.ok === true
  } catch {
    return false
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {})
  }
}
