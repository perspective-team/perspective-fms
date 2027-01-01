/**
 * ingest: penerima data GPS dari webhook McEasy, satu proses untuk semua site. Titik diteruskan ke `tlm:raw` di nomor
 * Redis site pemilik unitnya, lalu diproses worker site itu seperti data simulator.
 */
import { closeAllDb, coreDb, listSites, siteDb } from '@fms/db'
import { STREAM_DATA_FIELD, STREAM_MAXLEN, STREAMS } from '@fms/shared'
import { loadRootEnv } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import { ingestConfig } from './config'
import { createIngestServer, Ingest, WEBHOOK_PATH } from './server'
import { buildIndex, type UnitEntry } from './units'

loadRootEnv()
const log = pino({ name: 'ingest', level: process.env.LOG_LEVEL || 'info' })

const FLUSH_MS = 2000
const RELOAD_MS = 15_000

/** Unit aktif semua site aktif. Satu site gagal dibaca = semuanya gagal, supaya daftar lama tetap dipakai utuh. */
async function loadUnits(): Promise<UnitEntry[]> {
  const sites = (await listSites(coreDb({ max: 1, applicationName: 'fms-ingest' }))).filter((s) => s.isActive)
  const perSite = await Promise.all(
    sites.map(async (s) => {
      const sql = siteDb(s.id, { max: 1, applicationName: 'fms-ingest', readOnly: true })
      const rows = await sql<{ id: string; imei: string | null }[]>`
        SELECT id, devices->>'gps_imei' AS imei FROM unit WHERE is_active`
      return rows.map((r) => ({ siteId: s.id, redisDb: s.redisDb, unitId: r.id, imei: r.imei }))
    }),
  )
  return perSite.flat()
}

async function main() {
  const { secret, enforce, token, port } = ingestConfig()

  const units = await loadUnits()
  let index = buildIndex(units)
  const redis = new Map<number, ReturnType<typeof createRedis>>()
  const ingest = new Ingest({
    secret,
    enforce,
    index: () => index,
    log,
    write: async (db, points) => {
      let r = redis.get(db)
      if (!r) {
        r = createRedis('ingest', { db })
        redis.set(db, r)
      }
      const p = r.pipeline()
      for (const t of points)
        p.xadd(
          STREAMS.telemetryRaw,
          'MAXLEN',
          '~',
          STREAM_MAXLEN.telemetryRaw,
          '*',
          STREAM_DATA_FIELD,
          JSON.stringify(t),
        )
      for (const [err] of (await p.exec()) ?? []) if (err) throw err
    },
  })
  const timers = [
    setInterval(() => void ingest.flush(), FLUSH_MS),
    setInterval(() => {
      loadUnits()
        .then((u) => {
          index = buildIndex(u)
        })
        .catch((err: unknown) =>
          log.warn({ err }, 'daftar unit gagal dimuat ulang, daftar lama tetap dipakai'),
        )
    }, RELOAD_MS),
  ]
  const server = createIngestServer(ingest, token)
  // ditutup dari bawah ke atas: berhenti menerima, kirim sisa buffer, baru putus koneksi
  installShutdown(log, [
    { name: 'db', close: () => closeAllDb() },
    { name: 'redis', close: () => Promise.all([...redis.values()].map((r) => r.quit())) },
    { name: 'buffer', close: () => ingest.flush().then(() => ingest.flush()) },
    {
      name: 'http',
      close: () => {
        for (const t of timers) clearInterval(t)
        return new Promise((done) => {
          server.close(done)
          server.closeIdleConnections()
        })
      },
    },
  ])
  server.on('error', (err) => {
    log.fatal({ err }, 'ingest gagal start')
    process.exit(1)
  })
  server.listen(port, () => {
    // token tidak ditulis ke log
    const path = token ? `${WEBHOOK_PATH}/<MCEASY_WEBHOOK_TOKEN>` : WEBHOOK_PATH
    log.info({ port, path, units: units.length }, 'ingest siap')
    if (!enforce) log.warn({}, 'signature McEasy tidak diwajibkan (MCEASY_SIGNATURE_MODE=log)')
  })
}

main().catch((err) => {
  log.fatal({ err }, 'ingest gagal start')
  process.exit(1)
})
