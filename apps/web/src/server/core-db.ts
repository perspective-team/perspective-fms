import 'server-only'
import { coreDb, type Db } from '@fms/db'

/** Pool ke schema `core` (akun, role, daftar site) untuk proses web. */
export function core(): Db {
  return coreDb({ applicationName: 'fms-web-core' })
}
