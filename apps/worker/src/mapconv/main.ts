/**
 * mapconv: service konversi peta dasar (GeoPDF/GeoTIFF jadi MBTiles) memakai GDAL di image worker.
 * Jalan di network `internal` (tanpa internet). Satu job sekaligus dari stream `mapconv:jobs`; saat stream kosong,
 * baris `queued` di DB disapu juga (DB sumber kebenaran antrean).
 */
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { checkSiteRedis, closeAllDb, getDb } from '@fms/db'
import { channelsFor, type MapconvJob } from '@fms/shared'
import { loadRootEnv, processSite, siteMapsDir } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import { cleanOrphans, consumeStep, ensureGroup, processJob, recoverInterrupted, sweepQueue } from './jobs'

loadRootEnv()
const log = pino({ name: 'mapconv', level: process.env.LOG_LEVEL ?? 'info' })

const CLEAN_INTERVAL_MS = 24 * 3600_000

async function main() {
  const site = processSite()
  const sql = getDb({ max: 2, applicationName: 'fms-mapconv' })
  await checkSiteRedis(sql, site)
  const dir = siteMapsDir(site.id)
  // tmp/ cuma dipakai job yang sedang jalan: sisa proses yang mati dibuang
  await rm(join(dir, 'tmp'), { recursive: true, force: true })
  for (const sub of ['uploads', 'tiles', 'tmp']) await mkdir(join(dir, sub), { recursive: true })

  const redis = createRedis('mapconv', { db: site.redisDb })
  const blocker = createRedis('mapconv-reader', { db: site.redisDb })
  let running = true
  await ensureGroup(redis)
  const interrupted = await recoverInterrupted(sql)
  const cleaned = await cleanOrphans(sql, dir)
  const timer = setInterval(() => {
    cleanOrphans(sql, dir).catch((err: unknown) => log.warn({ err }, 'gagal bersihkan file peta'))
  }, CLEAN_INTERVAL_MS)

  installShutdown(log, [
    { name: 'db', close: () => closeAllDb() },
    { name: 'redis', close: () => redis.quit() },
    { name: 'reader', close: () => blocker.disconnect() },
    {
      name: 'loop',
      close: () => {
        running = false
        clearInterval(timer)
      },
    },
  ])
  log.info({ dir, interrupted, cleaned }, 'mapconv siap')

  const ctx = { dir, redis, channels: channelsFor(site.id), log }
  // entri tertunda dulu (proses lama mati sebelum XACK; barisnya sudah INTERRUPTED, jadi cuma di-ACK), lalu entri baru
  const handle = async (job: MapconvJob | null, entryId: string) => {
    if (!job) log.warn({ entryId }, 'job mapconv rusak, dilewati')
    else if (!(await processJob(sql, job.basemapId, ctx)))
      log.info({ id: job.basemapId }, 'job bukan antrean (sudah diproses/dihapus), dilewati')
  }
  let cursor = '0'
  while (running) {
    try {
      let got = false
      cursor = await consumeStep(blocker, cursor, async (job, entryId) => {
        got = true
        await handle(job, entryId)
      })
      // stream kosong (pertama kali = saat start): DB sumber kebenaran, sapu job `queued` tanpa entri stream
      let more = !got && cursor === '>'
      while (running && more) more = await sweepQueue(sql, ctx)
    } catch (err) {
      if (!running) break
      if (String(err).includes('NOGROUP')) {
        // stream dihapus (mis. seed ulang): buat ulang group
        await ensureGroup(redis).catch(() => {})
        cursor = '0'
        continue
      }
      log.error({ err }, 'loop mapconv error, coba lagi')
      // entri yang gagal belum di-ACK: baca ulang antrean tertunda setelah jeda
      cursor = '0'
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
}

main().catch((err) => {
  log.fatal({ err }, 'mapconv gagal start')
  process.exit(1)
})
