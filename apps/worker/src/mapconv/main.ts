/**
 * mapconv: service konversi peta dasar (GeoPDF/GeoTIFF jadi MBTiles) memakai GDAL di image worker.
 * Jalan di network `internal` (tanpa internet). Satu job sekaligus dari stream `mapconv:jobs`.
 */
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { closeDb, getDb } from '@fms/db'
import { CONSUMER_GROUPS, mapconvJobSchema, STREAM_DATA_FIELD, STREAMS } from '@fms/shared'
import { loadRootEnv, siteMapsDir } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import type { StreamReply } from '../entries'
import { cleanOrphans, processJob, recoverInterrupted } from './jobs'

loadRootEnv()
const log = pino({ name: 'mapconv', level: process.env.LOG_LEVEL ?? 'info' })

/** Satu konsumen saja (satu container): nama tetap, jadi entri tertunda milik proses lama terbaca lagi saat start. */
const CONSUMER = 'mapconv'
const CLEAN_INTERVAL_MS = 24 * 3600_000

async function main() {
  const dir = siteMapsDir()
  // tmp/ cuma dipakai job yang sedang jalan: sisa proses yang mati dibuang
  await rm(join(dir, 'tmp'), { recursive: true, force: true })
  for (const sub of ['uploads', 'tiles', 'tmp']) await mkdir(join(dir, sub), { recursive: true })

  const sql = getDb({ max: 2, applicationName: 'fms-mapconv' })
  const redis = createRedis('mapconv')
  const blocker = createRedis('mapconv-reader')
  let running = true
  try {
    await redis.xgroup('CREATE', STREAMS.mapconvJobs, CONSUMER_GROUPS.mapconv, '$', 'MKSTREAM')
  } catch (err) {
    if (!String(err).includes('BUSYGROUP')) throw err
  }
  const interrupted = await recoverInterrupted(sql)
  const cleaned = await cleanOrphans(sql, dir)
  const timer = setInterval(() => {
    cleanOrphans(sql, dir).catch((err: unknown) => log.warn({ err }, 'gagal bersihkan file peta'))
  }, CLEAN_INTERVAL_MS)

  installShutdown(log, [
    { name: 'db', close: () => closeDb() },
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

  // entri tertunda dulu (proses lama mati sebelum XACK; barisnya sudah INTERRUPTED, jadi cuma di-ACK), lalu entri baru
  let cursor = '0'
  while (running) {
    try {
      // BLOCK tidak berlaku untuk cursor '0' (entri tertunda langsung dibalas, boleh kosong)
      const res = (await blocker.xreadgroup(
        'GROUP',
        CONSUMER_GROUPS.mapconv,
        CONSUMER,
        'COUNT',
        1,
        'BLOCK',
        5000,
        'STREAMS',
        STREAMS.mapconvJobs,
        cursor,
      )) as StreamReply
      const msgs = res?.[0]?.[1] ?? []
      if (cursor === '0' && msgs.length === 0) cursor = '>'
      for (const [entryId, fields] of msgs) {
        let raw: unknown = null
        try {
          raw = JSON.parse(fields ? (fields[fields.indexOf(STREAM_DATA_FIELD) + 1] ?? 'null') : 'null')
        } catch {}
        const job = mapconvJobSchema.safeParse(raw)
        if (!job.success) log.warn({ entryId }, 'job mapconv rusak, dilewati')
        else if (!(await processJob(sql, job.data.basemapId, { dir, redis, log })))
          log.info({ id: job.data.basemapId }, 'job bukan antrean (sudah diproses/dihapus), dilewati')
        await redis.xack(STREAMS.mapconvJobs, CONSUMER_GROUPS.mapconv, entryId)
      }
    } catch (err) {
      if (!running) break
      log.error({ err }, 'loop mapconv error, coba lagi')
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
}

main().catch((err) => {
  log.fatal({ err }, 'mapconv gagal start')
  process.exit(1)
})
