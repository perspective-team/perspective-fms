/**
 * @fms/worker: konsumsi `tlm:raw` + `evt:ops` (consumer group, at-least-once), hitung turunan,
 * tulis DB, simpan status live di Redis, publikasikan event UI. Lihat docs/04-architecture.md.
 */
import {
  activateSiteProfile,
  checkSiteRedis,
  closeAllDb,
  closeEndedSimSessions,
  getDb,
  refreshStateDaily,
  refreshTrailHourly,
} from '@fms/db'
import { shiftAt, siteTimeZone } from '@fms/domain'
import {
  CONSUMER_GROUPS,
  channelsFor,
  KEYS,
  STREAM_MAXLEN,
  STREAMS,
  type UiEvent,
  type UnitLite,
  workerCommandSchema,
} from '@fms/shared'
import { loadRootEnv, processSite } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import { loadConfig } from './config'
import { loadContext } from './context'
import { Dispatch } from './dispatch'
import { parseEntries, type StreamReply } from './entries'
import { computeKpi } from './kpi'
import { changedUnits } from './live-delta'
import { Processor, type ProcessorState } from './processor'
import { closeTimedOutSessions } from './sessions'
import { loadScheduleIntoProcess } from './shift-schedule'
import { switchSiteProfile } from './site-profile'
import { DbWriter } from './writer'

loadRootEnv()
const cfg = loadConfig()
const log = pino({ name: 'worker', level: cfg.LOG_LEVEL })

const BATCH = 2000
const FUTURE_TOLERANCE_MS = 15 * 60_000
/** Umur log login/logout/login gagal di audit_log site (baris hasil impor); yang di core: `core.purge_auth_log()`. */
const AUTH_LOG_RETENTION_DAYS = 90

async function ensureGroups(redis: ReturnType<typeof createRedis>) {
  for (const stream of [STREAMS.telemetryRaw, STREAMS.ops]) {
    try {
      await redis.xgroup('CREATE', stream, CONSUMER_GROUPS.worker, '$', 'MKSTREAM')
    } catch (err) {
      if (!String(err).includes('BUSYGROUP')) throw err
    }
  }
}

async function main() {
  const site = processSite()
  const channels = channelsFor(site.id)
  const sql = getDb({ max: 6, applicationName: 'fms-worker' })
  await checkSiteRedis(sql, site)
  const redis = createRedis('worker', { db: site.redisDb })
  const blocker = createRedis('worker-reader', { db: site.redisDb })
  const writer = new DbWriter(sql, log)
  let running = true
  const timers: NodeJS.Timeout[] = []

  await ensureGroups(redis)
  // profil site (data master/peta + zona waktu site) sebelum apa pun yang memakai shift atau data site
  const profile = await activateSiteProfile(sql, site.id)
  log.info({ profile, tz: siteTimeZone() }, 'profil site dimuat')
  // jadwal shift sebelum `shiftAt` pertama; simulator yang sudah jalan ikut memuat ulang
  const schedule = await loadScheduleIntoProcess(sql, redis, { channels, notifySim: true })
  log.info({ versions: schedule.length }, 'jadwal shift dimuat')
  const ctx = await loadContext(sql)
  ctx.log = log
  const proc = new Processor(ctx, sql, redis, writer, {
    channels,
    saveIntervalS: cfg.TELEMETRY_SAVE_INTERVAL_S,
    log,
  })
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

  installShutdown(log, [
    { name: 'db', close: () => closeAllDb() },
    { name: 'redis', close: () => redis.quit() },
    // state tidak disimpan saat berhenti: checkpoint cuma di batas batch bersama XACK (#5)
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

  // "sekarang" untuk offline, timeout sesi, KPI: jam simulasi kalau ada, kalau tidak (alat asli) jam dinding.
  // Bukan ts telemetri terakhir saja: gateway mati = jam site tetap jalan, jadi unit tetap bisa jadi offline (#23).
  // Sampel dari jam alat yang salah lebih dari 15 menit di depan dibuang di batch (FUTURE_TOLERANCE_MS).
  const simNow = async (): Promise<number> => {
    const t = Date.parse((await redis.hget(KEYS.simClock, 'simTime')) ?? '')
    return Math.max(Number.isFinite(t) ? t : Date.now(), proc.now)
  }
  // jam site tanpa proc.now (yang bisa ikut terdorong sampel masa depan): jam simulasi atau jam dinding
  const siteClock = async (): Promise<number> => {
    const t = await redis.hget(KEYS.simClock, 'simTime')
    const v = t ? Date.parse(t) : Number.NaN
    return Math.max(Number.isFinite(v) ? v : 0, Date.now())
  }

  // --- 1 detik: posisi unit yang berubah ke UI + snapshot live (klien baru dapat semua unit dari snapshot)
  const sentLite = new Map<string, UnitLite>()
  /** isi `KEYS.liveUnit` terakhir yang ditulis; unit yang sama tidak ditulis ulang, kecuali refresh penuh tiap 60 dtk (TTL 300) */
  const sentLive = new Map<string, string>()
  let fullAt = 0
  timers.push(
    setInterval(() => {
      // tetap jalan saat mengejar data (warm-up): unit di peta bergerak cepat, bukan peta kosong (demo)
      if (!proc.now) return
      const shift = shiftAt(new Date(proc.now || Date.now()))
      const shiftKey = `${shift.shiftDate}:${shift.code}`
      const lite = proc.liteUnits(shiftKey)
      const changed = changedUnits(lite, sentLite)
      const live = proc.liveUnits(shiftKey, lite)
      const p = redis.pipeline()
      if (changed.length > 0) {
        const ev: UiEvent = { type: 'units', data: changed }
        p.publish(channels.uiEvents, JSON.stringify(ev))
      }
      p.set(KEYS.liveSnapshot, JSON.stringify(live))
      const full = Date.now() - fullAt >= 60_000
      if (full) fullAt = Date.now()
      for (const u of live) {
        const json = JSON.stringify(u)
        if (!full && sentLive.get(u.id) === json) continue
        sentLive.set(u.id, json)
        p.set(KEYS.liveUnit(u.id), json, 'EX', 300)
      }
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
        // gagal (DB putus) tidak apa-apa: job tetap di antrian, ikut flush batch berikutnya
        void writer.flush().catch(() => {})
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
        .publish(channels.uiEvents, JSON.stringify(ev))
        .exec()
    } catch (err) {
      log.error({ err }, 'gagal hitung KPI')
    }
  }
  timers.push(setInterval(() => void kpiTick(), 10_000))

  // --- 1 jam: retensi telemetri + ANALYZE. Statistik planner hilang kalau DB mati tidak bersih,
  // dan autoanalyze baru jalan lagi setelah banyak perubahan; tanpa ini query laporan 30 hari 2-3x lebih lambat.
  const retention = async () => {
    const cutoff = new Date((await simNow()) - cfg.TELEMETRY_RETENTION_DAYS * 86_400_000)
    const res = await sql`DELETE FROM telemetry WHERE ts < ${cutoff}`
    if (res.count > 0) log.info({ deleted: res.count }, 'retensi telemetri')
    // log masuk/keluar (berisi IP) disimpan 90 hari jam asli; perubahan data tetap (riwayat hak akses, versi)
    const auth = await sql`
      DELETE FROM audit_log
      WHERE action IN ('login', 'logout', 'login_failed') AND ts < now() - make_interval(days => ${AUTH_LOG_RETENTION_DAYS})`
    if (auth.count > 0) log.info({ deleted: auth.count }, 'retensi log login')
    // gagal di sini tidak boleh melewatkan ANALYZE di bawah
    try {
      const [core] = await sql<{ deleted: number }[]>`SELECT core.purge_auth_log() AS deleted`
      if (core && core.deleted > 0) log.info({ deleted: core.deleted }, 'retensi log login core')
    } catch (err) {
      log.error({ err }, 'retensi log login core gagal')
    }
    await sql`ANALYZE`
  }
  void retention().catch((err) => log.error({ err }, 'retensi gagal'))

  // --- 5 menit: ringkasan status per hari produksi yang sudah tutup (laporan 7/30 hari baca dari sini)
  // + rollup jejak hauler per jam (halaman jejak 24 jam baca dari sini, #27)
  let rolling = false
  const rollup = async () => {
    // backlog belum habis: hari yang "sudah tutup" menurut jam simulasi belum lengkap di unit_state_log.
    // proc.now = data yang sudah diproses, jadi hari baru diringkas setelah datanya benar-benar masuk.
    if (!proc.live || !proc.now || rolling) return
    rolling = true // dua DELETE + INSERT bersamaan bisa tabrakan di unique index
    try {
      const now = new Date(proc.now)
      const days = await refreshStateDaily(sql, now)
      log.debug({ days }, 'ringkasan status harian')
      await refreshTrailHourly(sql, now)
    } finally {
      rolling = false
    }
  }
  timers.push(
    setInterval(() => void rollup().catch((err) => log.error({ err }, 'ringkasan status gagal')), 300_000),
  )
  timers.push(
    setInterval(() => void retention().catch((err) => log.error({ err }, 'retensi gagal')), 3_600_000),
  )

  // flush dengan backoff 1, 2, 4 ... maks 30 detik. Tanpa process.exit: `make dev` tidak me-restart worker.
  const flushWithRetry = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        await writer.flush(true)
        if (attempt > 0) log.info({ attempt }, 'DB tersambung lagi, tulis tertunda selesai')
        return
      } catch (err) {
        if (!running) throw err
        const ms = Math.min(30_000, 1000 * 2 ** attempt)
        log.error(
          { err, attempt, retryMs: ms, backlog: writer.backlog },
          'DB tidak bisa ditulis, dicoba lagi',
        )
        await new Promise((r) => setTimeout(r, ms))
      }
    }
  }

  // --- perintah ganti profil site (Pengaturan > Umum, developer): seed ulang lalu worker keluar (site-profile.ts)
  let loopStopped = () => {}
  const stopped = new Promise<void>((r) => {
    loopStopped = r
  })
  let switching = false
  const cmdSub = createRedis('worker-cmd', { db: site.redisDb })
  await cmdSub.subscribe(channels.workerCommand)
  cmdSub.on('message', (_ch, raw) => {
    let parsed: ReturnType<typeof workerCommandSchema.safeParse>
    try {
      parsed = workerCommandSchema.safeParse(JSON.parse(raw))
    } catch {
      log.warn({ raw }, 'perintah worker bukan JSON')
      return
    }
    if (!parsed.success) return log.warn({ issues: parsed.error.issues }, 'perintah worker tidak valid')
    if (switching) return log.warn({}, 'ganti profil site sedang berjalan, perintah diabaikan')
    switching = true
    void switchSiteProfile({
      ...parsed.data,
      sql,
      redis,
      channels,
      log,
      stop: async () => {
        running = false
        for (const t of timers) clearInterval(t)
        await stopped
        await writer.flush(true).catch((err) => log.error({ err }, 'flush sebelum seed gagal'))
      },
    })
      .catch((err) => log.error({ err }, 'ganti profil site gagal'))
      // keluar rapi; Docker menyalakan lagi dengan profil baru (make dev: jalankan ulang manual)
      .finally(() => process.kill(process.pid, 'SIGTERM'))
  })

  // --- loop konsumsi stream
  let readId = '0' // pesan tertunda (belum di-ACK) dulu, lalu yang baru
  let processed = 0
  let lastLog = Date.now()
  // total ms per tahap loop sejak start (log progres `pt`): mana yang memperlambat warm-up di server
  const PT = { read: 0, proc: 0, flush: 0, ack: 0, trim: 0 }
  while (running) {
    try {
      let pt = performance.now()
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
      )) as StreamReply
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
        void rollup().catch((err) => log.error({ err }, 'ringkasan status gagal'))
      }
      PT.read += performance.now() - pt
      pt = performance.now()
      for (const e of entries) {
        if (e.kind === 'tlm') proc.handleTelemetry(e.data)
        else await proc.handleOps(e.data)
      }
      PT.proc += performance.now() - pt
      pt = performance.now()
      // semua turunan + BBM batch ini tersimpan dulu (DB putus = ditunggu, bukan dibuang), baru checkpoint:
      // state worker + posisi stream dalam satu MULTI supaya restart lanjut dari titik yang sama persis
      await flushWithRetry()
      PT.flush += performance.now() - pt
      pt = performance.now()
      const ack = new Map<string, string[]>()
      for (const e of [...entries, ...bad]) ack.set(e.stream, [...(ack.get(e.stream) ?? []), e.id])
      const m = redis.multi().set(KEYS.workerState, JSON.stringify(proc.snapshot()))
      for (const [stream, ids] of ack) {
        for (let i = 0; i < ids.length; i += 1000)
          m.xack(stream, CONSUMER_GROUPS.worker, ...ids.slice(i, i + 1000))
      }
      await m.exec()
      PT.ack += performance.now() - pt
      pt = performance.now()
      // stream dipangkas worker sampai id terakhir batch ini yang sudah di-ACK (#32): entri belum diproses tidak
      // pernah dibuang, MAXLEN produsen cuma jaring pengaman. Balasan XREADGROUP urut id, semua di bawahnya sudah di-ACK.
      for (const [stream, msgs] of res ?? []) {
        const last = msgs.at(-1)?.[0]
        if (last) await redis.xtrim(stream, 'MINID', '~', last)
      }
      PT.trim += performance.now() - pt
      if (bad.length > 0) log.warn({ count: bad.length }, 'pesan tidak valid dilewati')
      processed += entries.length
      if (Date.now() - lastLog > 15_000) {
        lastLog = Date.now()
        const jobs = Object.fromEntries(
          [...writer.stats].map(([k, v]) => [k, `${v.n}/${Math.round(v.ms)}ms`]),
        )
        writer.stats.clear()
        // sisa stream = entri belum diproses (sudah dipangkas sampai ACK); dekat MAXLEN = data mulai terbuang
        const lag = await redis.xlen(STREAMS.telemetryRaw)
        if (lag > STREAM_MAXLEN.telemetryRaw / 2)
          log.warn(
            { lag, maxlen: STREAM_MAXLEN.telemetryRaw },
            'worker ketinggalan jauh, telemetri lama bisa terbuang',
          )
        log.info(
          {
            processed,
            simTime: proc.now ? new Date(proc.now).toISOString() : null,
            live: proc.live,
            jobs,
            pt: Object.fromEntries(Object.entries(PT).map(([k, v]) => [k, Math.round(v)])),
          },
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
  loopStopped()
}

main().catch((err) => {
  log.fatal({ err }, 'worker gagal start')
  process.exit(1)
})
