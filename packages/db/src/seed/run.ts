/**
 * `pnpm seed`: kosongkan tabel lalu isi ulang master, peta, dan (nanti) histori. Aman diulang.
 *   --only=master   hanya master + peta
 */
import { loadRootEnv } from '@fms/shared/config'
import { closeDb, getDb } from '../client'
import { seedMaster, truncateAll } from './master'

loadRootEnv()

async function main() {
  const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1]
  const historyDays = Number(process.env.HISTORY_DAYS ?? 30)
  const sql = getDb({ max: 4, applicationName: 'fms-seed' })
  const t0 = performance.now()

  const counts = await sql.begin(async (tx) => {
    await truncateAll(tx as never)
    return seedMaster(tx as never, { historyDays })
  })
  console.info(
    'Master & peta:',
    Object.entries(counts)
      .map(([k, v]) => `${k}=${v}`)
      .join(' '),
  )

  if (only !== 'master') {
    console.info('Histori 30 hari: belum tersedia (dibuat di Fase 4).')
  }
  console.info(`Seed selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} dtk`)
}

main()
  .catch((err) => {
    console.error('Seed gagal:', err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
