/**
 * `pnpm --filter @fms/db backfill:hm`: isi HM breakdown dan isi BBM histori yang masih kosong
 * di DB yang sudah di-seed sebelumnya, tanpa seed ulang. Cuma mengisi NULL, aman diulang.
 */
import { loadRootEnv } from '@fms/shared/config'
import { closeAllDb, getDb } from '../site-db'
import { backfillHistoryHm } from './history'

loadRootEnv()

backfillHistoryHm(getDb({ max: 1, applicationName: 'fms-backfill-hm' }))
  .then((n) => console.info(`HM diisi: breakdown=${n.breakdown} refuel_event=${n.refuel}`))
  .catch((err) => {
    console.error('Backfill HM gagal:', err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeAllDb())
