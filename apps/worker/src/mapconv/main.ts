/**
 * mapconv: service konversi peta dasar (GeoPDF/GeoTIFF jadi MBTiles) memakai GDAL di image worker.
 * Jalan di network `internal` (tanpa internet). Kerangka saja; konverternya menyusul di Task 3.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadRootEnv, siteMapsDir } from '@fms/shared/config'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'

loadRootEnv()
const log = pino({ name: 'mapconv', level: process.env.LOG_LEVEL ?? 'info' })

async function main() {
  const dir = siteMapsDir()
  for (const sub of ['uploads', 'tiles', 'tmp']) await mkdir(join(dir, sub), { recursive: true })
  installShutdown(log, [])
  log.info({ dir }, 'mapconv siap')
  // tahan proses tetap hidup sampai SIGTERM (installShutdown yang keluar)
  setInterval(() => {}, 1 << 30)
}

main().catch((err) => {
  log.fatal({ err }, 'mapconv gagal start')
  process.exit(1)
})
