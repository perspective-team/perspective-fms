import 'server-only'
import { type DbTx, siteDb } from '@fms/db'
import { currentSite } from './site-context'

/** Pool Postgres site yang sedang dikerjakan (satu per site per proses, aman dengan hot reload). */
export function db() {
  return siteDb(currentSite().id, { max: 10, applicationName: 'fms-web' })
}

/** Koneksi di dalam `db().begin(...)`. */
export type Tx = DbTx
