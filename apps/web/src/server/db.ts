import 'server-only'
import { type DbTx, getDb } from '@fms/db'

/** Pool Postgres untuk proses web (satu per site per proses, aman dengan hot reload). */
export function db() {
  return getDb({ max: 10, applicationName: 'fms-web' })
}

/** Koneksi di dalam `db().begin(...)`. */
export type Tx = DbTx
