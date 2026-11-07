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
