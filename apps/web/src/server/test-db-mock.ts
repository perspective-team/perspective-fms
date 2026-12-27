/**
 * Pengganti `@/server/db` dan `@/server/core-db` untuk tes service yang butuh DB sungguhan:
 * `vi.mock('@/server/db', () => import('@/server/test-db-mock'))`, lalu `bindTx(sql)` di dalam `withRollback`.
 * `db()` mengembalikan transaksi tes; `db().begin(fn)` jalan sebagai savepoint, jadi tetap ikut dibatalkan.
 */
import type { Db, DbTx } from '@fms/db'

let current: Db | null = null

/** Pakai transaksi tes ini untuk `db()` berikutnya (null = lepas). */
export function bindTx(sql: Db | null): void {
  current = sql
}

export function db(): Db {
  const tx = current
  if (!tx) throw new Error('transaksi tes belum dibuka: panggil bindTx(sql) di dalam withRollback')
  return new Proxy(tx, {
    get: (t, k, r) =>
      k === 'begin'
        ? (fn: (tx: Db) => Promise<unknown>) => (t as unknown as DbTx).savepoint(fn as never)
        : Reflect.get(t, k, r),
  })
}

/** Sama dengan `db()`: tes yang memakai keduanya jalan di dalam `withCoreRollback`. */
export const core = db

export type Tx = DbTx
