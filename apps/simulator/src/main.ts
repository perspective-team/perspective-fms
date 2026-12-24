/**
 * @fms/simulator: emulator alat di 40 unit. Mengirim telemetri mentah ke `tlm:raw`, jam simulasi,
 * dan event yang di dunia nyata diinput manusia ke `evt:ops`. Mematuhi perintah `cmd:sim`.
 * Saat start: lanjut dari snapshot (kalau ada) atau warm-up dari awal shift sampai jam sekarang.
 */
import { applySiteProfile, SiteRedisError, siteDbUrl } from '@fms/db'
import { INITIAL_SCHEDULE, shiftAtIn, siteTimeZone } from '@fms/domain'
import { channelsFor, KEYS, type SimCommand, simCommandSchema } from '@fms/shared'
import { loadRootEnv, processSite } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'
import { loadConfig } from './config'
import { SimEngine } from './engine'
import { createFleetSource, loadInitialFleetData, watchSite } from './fleet-source'
import { Publisher } from './publisher'
import { readSimSchedule, waitForSiteProfileSeed } from './schedule'
import { loadWorld } from './world'

loadRootEnv()
const cfg = loadConfig()
const log = pino({ name: 'simulator', level: cfg.LOG_LEVEL })

const SNAPSHOT_EVERY_MS = 30_000
const WARMUP_CHUNK_S = 60
const MAX_LAG = 60_000
/** Akhir warm-up yang dikirim dengan jeda sampel normal (sebelumnya `WARMUP_EMIT_INTERVAL_S`). */
const WARMUP_DENSE_MS = 15 * 60_000

/** Langsung keluar: shutdown biasa masih menulis snapshot ke nomor Redis yang salah. */
function refuse(err: unknown): never {
  log.fatal({ err }, 'nomor Redis bukan milik site ini, simulator berhenti')
  process.exit(1)
}

async function main() {
  const site = processSite()
  const channels = channelsFor(site.id)
  // sebelum data apa pun dibaca: kalau database mati, file cadangan yang dipakai milik site ini
  applySiteProfile(site.id)
  log.info({ profile: site.id, tz: siteTimeZone() }, 'profil site dimuat')
  const fleetSource = createFleetSource({ databaseUrl: siteDbUrl(site.id), site, log })
  // sebelum Redis disentuh
  const dbUp = await fleetSource.verify()
  const redis = createRedis('simulator', { db: site.redisDb })
  const sub = createRedis('simulator-sub', { db: site.redisDb })
  const commands: SimCommand[] = []
  let running = true
  let loopTimer: NodeJS.Timeout | null = null
  let stopWatch = () => {}
  let engine: SimEngine | null = null
  const pub = new Publisher(redis, channels)

  const saveSnapshot = async () => {
    if (engine) await redis.set(KEYS.simState, engine.snapshot())
  }

  installShutdown(log, [
    { name: 'redis', close: () => redis.quit() },
    { name: 'db', close: () => fleetSource.close() },
    { name: 'snapshot', close: () => saveSnapshot() },
    { name: 'subscriber', close: () => sub.quit() },
    {
      name: 'loop',
      close: async () => {
        running = false
        if (loopTimer) clearTimeout(loopTimer)
        stopWatch()
        await pub.flush().catch(() => {})
      },
    },
  ])

  if (!cfg.SIM_ENABLED) {
    // jam simulasi lama jangan tertinggal: worker dan web lalu memakai jam dinding (alat asli)
    await redis.del(KEYS.simClock)
    log.info({}, 'SIM_ENABLED=false: simulator tidak berjalan (data dari alat asli)')
    return
  }

  if (!dbUp) stopWatch = watchSite(fleetSource, refuse)
  // ganti profil site sedang seed ulang (worker): tunggu, jangan memuat peta/fleet yang sedang dikosongkan
  await waitForSiteProfileSeed(redis, log)
  const fleetData = await loadInitialFleetData(fleetSource, log, dbUp ? {} : { tries: 1 })
  const world = loadWorld(fleetData)
  await pub.ensureGroups()

  // --- tentukan titik mulai
  const fixedStart = cfg.SIM_START_TIME ? Date.parse(cfg.SIM_START_TIME) : null
  // jam site tidak pernah mundur: jam terakhir yang sudah dikirim (hash sim:clock, dihapus `make seed`) jadi batas bawah
  const lastSent = Date.parse((await redis.hget(KEYS.simClock, 'simTime')) ?? '')
  const floor = Number.isFinite(lastSent) ? lastSent : 0
  const targetNow = () => Math.max(fixedStart ?? Date.now(), floor)
  if (fixedStart && fixedStart < floor)
    log.warn(
      { simTime: new Date(floor).toISOString() },
      'SIM_START_TIME lebih awal dari jam terakhir, dipakai jam terakhir',
    )
  const opts = {
    seed: cfg.SIM_SEED,
    emitIntervalS: cfg.SIM_EMIT_INTERVAL_S,
    randomEvents: cfg.SIM_RANDOM_EVENTS,
    randomWeather: cfg.SIM_RANDOM_WEATHER,
  }
  // warm-up dari awal shift tetap jalan, tapi data yang lebih tua dari jam terakhir tidak dikirim lagi
  const sink = {
    telemetry: (m: Parameters<Publisher['telemetry']>[0]) => {
      if (Date.parse(m.ts) >= floor) pub.telemetry(m)
    },
    ops: (e: Parameters<Publisher['op']>[0]) => {
      if (Date.parse(e.ts) >= floor) pub.op(e)
    },
  }

  // --- perintah dari control room (diterapkan di awal tick live berikutnya). Subscribe sebelum membaca
  // jadwal shift supaya `shift_schedule` yang datang selama start tidak hilang (cuma membaca ulang key).
  await sub.subscribe(channels.simCommand)
  sub.on('message', (_ch, raw) => {
    try {
      const parsed = simCommandSchema.safeParse(JSON.parse(raw))
      if (parsed.success) commands.push(parsed.data)
      else log.warn({ issues: parsed.error.issues }, 'perintah simulator tidak valid')
    } catch {
      log.warn({ raw }, 'perintah simulator bukan JSON')
    }
  })

  // jadwal shift dari salinan Redis (ditulis worker saat start; bisa start bersamaan, jadi ditunggu)
  const fromRedis = await readSimSchedule(redis, { waitMs: 15_000, pollMs: 500 })
  log.info(
    { source: fromRedis ? 'redis' : 'bawaan', versions: (fromRedis ?? INITIAL_SCHEDULE).length },
    'jadwal shift',
  )

  const saved = fixedStart ? null : await redis.get(KEYS.simState)
  if (saved) {
    try {
      const probe = new SimEngine(world, sink, opts, targetNow())
      probe.restore(saved)
      if (fromRedis) probe.setSchedule(fromRedis)
      if (targetNow() - probe.simTime < 6 * 3_600_000) {
        engine = probe
        log.info({ simTime: new Date(probe.simTime).toISOString() }, 'lanjut dari snapshot')
      }
    } catch (err) {
      log.warn({ err }, 'snapshot tidak bisa dipakai, mulai baru')
    }
  }
  if (!engine) {
    const schedule = fromRedis ?? INITIAL_SCHEDULE
    const start = shiftAtIn(schedule, new Date(targetNow())).start.getTime()
    engine = new SimEngine(world, sink, opts, start, schedule)
    log.info({ from: new Date(start).toISOString() }, 'mulai baru dari awal shift')
  }
  engine.speed = cfg.SIM_SPEED
  const eng = engine

  // --- warm-up: fast-forward sampai jam target, dengan backpressure ke worker
  const warmTarget = targetNow()
  if (eng.simTime < warmTarget - 5000) {
    const t0 = Date.now()
    // histori yang sudah lewat cukup sampel jarang; 15 menit terakhir rapat seperti live
    eng.coarseEmitUntil = warmTarget - WARMUP_DENSE_MS
    log.info({ minutes: Math.round((warmTarget - eng.simTime) / 60000) }, 'warm-up dimulai')
    let chunks = 0
    while (running && eng.simTime < warmTarget - 1000) {
      const step = Math.min(WARMUP_CHUNK_S, Math.ceil((warmTarget - eng.simTime) / 1000))
      eng.advance(step)
      await pub.flush()
      if (++chunks % 10 === 0) {
        if (eng.simTime >= floor) await pub.clock(eng.simTime, eng.speed, false, eng.weather)
        await saveSnapshot()
        let lag = await pub.lag()
        while (running && lag > MAX_LAG) {
          await new Promise((r) => setTimeout(r, 500))
          lag = await pub.lag()
        }
      }
    }
    log.info({ seconds: Math.round((Date.now() - t0) / 1000) }, 'warm-up selesai')
    // jam dinding maju selama warm-up: kejar lagi (tanpa SIM_START_TIME)
    if (!fixedStart && Date.now() > eng.simTime + 2000)
      eng.advance(Math.floor((Date.now() - eng.simTime) / 1000))
    await pub.flush()
  }

  // --- loop live: 1 tick per detik nyata, maju `speed` detik simulasi
  let carry = 0
  let lastSnap = Date.now()
  let next = Date.now()
  const tick = async () => {
    if (!running) return
    try {
      for (const c of commands.splice(0)) {
        log.info({ cmd: c.cmd }, 'perintah diterima')
        if (c.cmd === 'site_profile_reload') {
          // worker seed ulang profil lain: berhenti tanpa snapshot (state lama tidak cocok dengan peta baru);
          // Docker menyalakan lagi, start menunggu seed selesai (make dev: jalankan ulang manual)
          engine = null
          running = false
          process.kill(process.pid, 'SIGTERM')
          return
        }
        if (c.cmd === 'shift_schedule') {
          const s = await readSimSchedule(redis, { waitMs: 0, pollMs: 0 })
          if (s) eng.setSchedule(s)
          log.info(
            { source: s ? 'redis' : 'tidak ada', versions: s?.length ?? null },
            'jadwal shift dimuat ulang',
          )
          continue
        }
        if (c.cmd === 'fleets_changed' || c.cmd === 'roads_changed' || c.cmd === 'reset') {
          // fleet/jalan di database berubah (Setting fleet, pengganti, Site Editor, Demo reset): muat ulang dulu
          const d = await fleetSource.load()
          if (d) {
            const dropped = eng.applyFleetData(d)
            if (dropped.length > 0)
              log.warn({ routes: dropped }, 'rute tidak tersambung di jaringan jalan baru, dibuang')
            log.info({ fleets: d.fleets.length }, 'fleet dimuat ulang')
          } else log.error({}, 'fleet gagal dimuat ulang, data lama dipakai')
          if (c.cmd !== 'reset') continue
        }
        if (c.cmd === 'reset') await redis.del(KEYS.simState)
        eng.command(c)
      }
      if (!eng.paused) {
        carry += eng.speed
        const whole = Math.floor(carry)
        carry -= whole
        if (whole > 0) eng.advance(whole)
      }
      await pub.flush()
      await pub.clock(eng.simTime, eng.speed, eng.paused, eng.weather)
      if (Date.now() - lastSnap > SNAPSHOT_EVERY_MS) {
        lastSnap = Date.now()
        await saveSnapshot()
      }
    } catch (err) {
      if (err instanceof SiteRedisError) refuse(err)
      log.error({ err }, 'tick gagal')
    }
    next += 1000
    loopTimer = setTimeout(tick, Math.max(0, next - Date.now()))
  }
  log.info({ speed: eng.speed, simTime: new Date(eng.simTime).toISOString() }, 'simulasi live berjalan')
  void tick()
}

main().catch((err) => {
  log.fatal({ err }, 'simulator gagal start')
  process.exit(1)
})
