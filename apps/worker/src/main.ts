/**
 * @fms/worker: konsumsi `tlm:raw` + `evt:ops` (consumer group, at-least-once), hitung turunan,
 * tulis DB, simpan status live di Redis, publikasikan event UI. Lihat docs/04-architecture.md.
 */
import { closeDb, closeEndedSimSessions, getDb, refreshStateDaily } from '@fms/db'
import { shiftAt } from '@fms/domain'
import {
  CHANNELS,
  CONSUMER_GROUPS,
  KEYS,
  type OpsEvent,
  opsEventSchema,
  STREAM_DATA_FIELD,
  STREAMS,
  type TelemetryV1,
  telemetryV1Schema,
  type UiEvent,
} from '@fms/shared'
import { loadRootEnv } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import { loadConfig } from './config'
import { loadContext } from './context'
import { Dispatch } from './dispatch'
import { computeKpi } from './kpi'
import { Processor, type ProcessorState } from './processor'
import { closeTimedOutSessions } from './sessions'
import { loadScheduleIntoProcess } from './shift-schedule'
import { DbWriter } from './writer'

loadRootEnv()
const cfg = loadConfig()
const log = pino({ name: 'worker', level: cfg.LOG_LEVEL })

const BATCH = 2000
const FUTURE_TOLERANCE_MS = 15 * 60_000

type Entry =
  | { stream: string; id: string; ts: number; kind: 'tlm'; data: TelemetryV1 }
  | { stream: string; id: string; ts: number; kind: 'ops'; data: OpsEvent }

async function ensureGroups(redis: ReturnType<typeof createRedis>) {
  for (const stream of [STREAMS.telemetryRaw, STREAMS.ops]) {
    try {
      await redis.xgroup('CREATE', stream, CONSUMER_GROUPS.worker, '$', 'MKSTREAM')
    } catch (err) {
      if (!String(err).includes('BUSYGROUP')) throw err
    }
  }
}

function parseEntries(res: [string, [string, string[]][]][] | null): {
  entries: Entry[]
  bad: { stream: string; id: string }[]
} {
  const entries: Entry[] = []
  const bad: { stream: string; id: string }[] = []
  for (const [stream, msgs] of res ?? []) {
    for (const [id, fields] of msgs) {
      const raw = fields[fields.indexOf(STREAM_DATA_FIELD) + 1]
      try {
        const json = JSON.parse(raw ?? 'null')
        if (stream === STREAMS.telemetryRaw) {
          const p = telemetryV1Schema.safeParse(json)
          if (p.success) entries.push({ stream, id, ts: Date.parse(p.data.ts), kind: 'tlm', data: p.data })
          else bad.push({ stream, id })
        } else {
          const p = opsEventSchema.safeParse(json)
          if (p.success) entries.push({ stream, id, ts: Date.parse(p.data.ts), kind: 'ops', data: p.data })
          else bad.push({ stream, id })
        }
      } catch {
        bad.push({ stream, id })
      }
    }
  }
  // urut waktu; event ops lebih dulu kalau waktunya sama (status operator berlaku sebelum sampel)
  entries.sort((a, b) => a.ts - b.ts || (a.kind === b.kind ? 0 : a.kind === 'ops' ? -1 : 1))
  return { entries, bad }
}

async function main() {
  const sql = getDb({ max: 6, applicationName: 'fms-worker' })
  const redis = createRedis('worker')
  const blocker = createRedis('worker-reader')
  const writer = new DbWriter(sql, log)
  let running = true
  const timers: NodeJS.Timeout[] = []

  await ensureGroups(redis)
  // jadwal shift sebelum `shiftAt` pertama; simulator yang sudah jalan ikut memuat ulang
  const schedule = await loadScheduleIntoProcess(sql, redis, { notifySim: true })
  log.info({ versions: schedule.length }, 'jadwal shift dimuat')
  const ctx = await loadContext(sql)
  ctx.log = log
  const proc = new Processor(ctx, sql, redis, writer, { saveIntervalS: cfg.TELEMETRY_SAVE_INTERVAL_S, log })
  const savedRaw = await redis.get(KEYS.workerState)
  let saved: ProcessorState | null = null
  try {
    saved = savedRaw ? (JSON.parse(savedRaw) as ProcessorState) : null
  } catch {
    log.warn({}, 'state worker tersimpan rusak, mulai dari DB')
  }
  await proc.init(saved)
  const dispatch = new Dispatch(
    ctx,
    sql,
    writer,
    (ev, unitId) => proc.publish(ev, unitId),
    (id) => proc.units.get(id)?.status,
  )
  await dispatch.init()
  proc.dispatch = dispatch
  const s0 = shiftAt(new Date(proc.now || Date.now()))
  await proc.loadRitase(s0.shiftDate, s0.code)
  log.info({ units: proc.units.size, restored: !!saved }, 'worker siap')

  const saveState = async () => {
    await redis.set(KEYS.workerState, JSON.stringify(proc.snapshot()))
  }

  installShutdown(log, [
    { name: 'db', close: () => closeDb() },
    { name: 'redis', close: () => redis.quit() },
    { name: 'state', close: () => saveState() },
    { name: 'writer', close: () => writer.flush(true) },
    { name: 'reader', close: () => blocker.disconnect() },
    {
      name: 'loops',
      close: () => {
        running = false
        for (const t of timers) clearInterval(t)
      },
    },
  ])

  // jam simulasi (sumber "sekarang" untuk offline & KPI)
  const simNow = async (): Promise<number> => {
    const t = await redis.hget(KEYS.simClock, 'simTime')
    const v = t ? Date.parse(t) : Number.NaN
    return Number.isFinite(v) ? Math.max(v, proc.now) : proc.now || Date.now()
  }
  // jam site tanpa proc.now (yang bisa ikut terdorong sampel masa depan): jam simulasi atau jam dinding
  const siteClock = async (): Promise<number> => {
    const t = await redis.hget(KEYS.simClock, 'simTime')
    const v = t ? Date.parse(t) : Number.NaN
    return Math.max(Number.isFinite(v) ? v : 0, Date.now())
  }

  // --- 1 detik: posisi unit ke UI + snapshot live
  timers.push(
    setInterval(() => {
      if (!proc.live) return
      const shift = shiftAt(new Date(proc.now || Date.now()))
      const shiftKey = `${shift.shiftDate}:${shift.code}`
      const ev: UiEvent = { type: 'units', data: proc.liteUnits(shiftKey) }
      const live = proc.liveUnits(shiftKey)
      const p = redis
        .pipeline()
        .publish(CHANNELS.uiEvents, JSON.stringify(ev))
        .set(KEYS.liveSnapshot, JSON.stringify(live))
      for (const u of live) p.set(KEYS.liveUnit(u.id), JSON.stringify(u), 'EX', 300)
      void p.exec().catch((err) => log.warn({ err }, 'gagal publikasi posisi'))
    }, 1000),
  )

  // --- 5 detik: cek offline
  timers.push(
    setInterval(() => {
      if (!proc.live) return
      void simNow().then((n) => proc.checkOffline(n))
    }, 5000),
  )

  // --- 60 detik: tutup sesi tablet yang ditinggal (shift selesai + 2 jam, tablet sepi 30 menit)
  timers.push(
    setInterval(() => {
      if (!proc.live) return
      void (async () => {
        const now = new Date(await simNow())
        // sesi operator simulasi yang tertinggal (simulator berhenti sebelum logout): tutup di jam selesai shift
        const simClosed = await closeEndedSimSessions(sql, { now })
        if (simClosed.length > 0) proc.onSimSessionsClosed(simClosed)
        const closed = await closeTimedOutSessions({ sql, redis, simNow: now, wallNowMs: Date.now() })
        if (closed.length === 0) return
        await proc.onSessionsTimedOut(closed, now)
        void writer.flush()
        log.info({ sessions: closed.map((c) => c.session.id) }, 'sesi tablet ditutup (timeout)')
      })().catch((err) => log.error({ err }, 'tutup sesi timeout gagal'))
    }, 60_000),
  )

  // --- 10 detik: evaluasi saran dispatch (diproses tiap 60 detik waktu site)
  timers.push(
    setInterval(() => {
      if (!proc.live) return
      void simNow().then((n) => dispatch.evaluate(n))
    }, 10_000),
  )

  // --- 10 detik: KPI shift
  const kpiTick = async () => {
    try {
      const n = await simNow()
      const kpi = await computeKpi(sql, ctx, proc, n)
      const ev: UiEvent = { type: 'kpi', data: kpi }
      await redis
        .multi()
        .set(KEYS.liveKpiShift, JSON.stringify(kpi))
        .publish(CHANNELS.uiEvents, JSON.stringify(ev))
        .exec()
    } catch (err) {
      log.error({ err }, 'gagal hitung KPI')
    }
  }
  timers.push(setInterval(() => void kpiTick(), 10_000))

  // --- 30 detik: simpan state + flush BBM
  timers.push(
    setInterval(() => {
      void writer.flush(true).then(() => saveState())
    }, 30_000),
  )

  // --- 1 jam: retensi telemetri + ANALYZE. Statistik planner hilang kalau DB mati tidak bersih,
  // dan autoanalyze baru jalan lagi setelah banyak perubahan; tanpa ini query laporan 30 hari 2-3x lebih lambat.
  const retention = async () => {
    const cutoff = new Date((await simNow()) - cfg.TELEMETRY_RETENTION_DAYS * 86_400_000)
    const res = await sql`DELETE FROM telemetry WHERE ts < ${cutoff}`
    if (res.count > 0) log.info({ deleted: res.count }, 'retensi telemetri')
    await sql`ANALYZE`
  }
  void retention().catch((err) => log.error({ err }, 'retensi gagal'))

  // --- 5 menit: ringkasan status per hari produksi yang sudah tutup (laporan 7/30 hari baca dari sini)
  const rollup = async () => {
    const days = await refreshStateDaily(sql, new Date(await simNow()))
    if (days > 0) log.info({ days }, 'ringkasan status harian')
  }
  void rollup().catch((err) => log.error({ err }, 'ringkasan status gagal'))
  timers.push(
    setInterval(() => void rollup().catch((err) => log.error({ err }, 'ringkasan status gagal')), 300_000),
  )
  timers.push(
    setInterval(() => void retention().catch((err) => log.error({ err }, 'retensi gagal')), 3_600_000),
  )

  // --- loop konsumsi stream
  let readId = '0' // pesan tertunda (belum di-ACK) dulu, lalu yang baru
  let processed = 0
  let lastLog = Date.now()
  while (running) {
    try {
      const res = (await blocker.xreadgroup(
        'GROUP',
        CONSUMER_GROUPS.worker,
        cfg.WORKER_CONSUMER,
        'COUNT',
        BATCH,
        'BLOCK',
        1000,
        'STREAMS',
        STREAMS.telemetryRaw,
        STREAMS.ops,
        readId,
        readId,
      )) as [string, [string, string[]][]][] | null
      const total = (res ?? []).reduce((n, [, m]) => n + m.length, 0)
      if (readId === '0' && total === 0) {
        readId = '>'
        continue
      }
      const parsed = parseEntries(res)
      const { bad } = parsed
      // jam alat ngaco: telemetri > 15 menit di depan jam site dibuang (di-ACK sebagai rusak)
      const limit = (await siteClock()) + FUTURE_TOLERANCE_MS
      const entries = parsed.entries.filter((e) => {
        if (e.kind !== 'tlm' || e.ts <= limit) return true
        bad.push(e)
        return false
      })
      // hanya publikasi event per kejadian kalau sudah mengejar (bukan saat memproses buffer warm-up)
      const wasLive = proc.live
      proc.live = readId === '>' && total < BATCH / 2
      if (proc.live && !wasLive) {
        log.debug({}, 'worker sudah mengejar data, mode live')
        void kpiTick()
      }
      for (const e of entries) {
        if (e.kind === 'tlm') proc.handleTelemetry(e.data)
        else await proc.handleOps(e.data)
      }
      await writer.flush()
      const ack = new Map<string, string[]>()
      for (const e of [...entries, ...bad]) ack.set(e.stream, [...(ack.get(e.stream) ?? []), e.id])
      for (const [stream, ids] of ack) {
        for (let i = 0; i < ids.length; i += 1000)
          await redis.xack(stream, CONSUMER_GROUPS.worker, ...ids.slice(i, i + 1000))
      }
      if (bad.length > 0) log.warn({ count: bad.length }, 'pesan tidak valid dilewati')
      processed += entries.length
      if (Date.now() - lastLog > 15_000) {
        lastLog = Date.now()
        const jobs = Object.fromEntries(
          [...writer.stats].map(([k, v]) => [k, `${v.n}/${Math.round(v.ms)}ms`]),
        )
        writer.stats.clear()
        log.info(
          { processed, simTime: proc.now ? new Date(proc.now).toISOString() : null, live: proc.live, jobs },
          'progres',
        )
      }
    } catch (err) {
      if (!running) break
      if (String(err).includes('NOGROUP')) {
        // stream dihapus (mis. seed ulang): buat ulang group
        await ensureGroups(redis).catch(() => {})
        readId = '>'
        continue
      }
      log.error({ err }, 'loop konsumsi gagal, coba lagi')
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

main().catch((err) => {
  log.fatal({ err }, 'worker gagal start')
  process.exit(1)
})
