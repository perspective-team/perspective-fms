/**
 * `pnpm --filter @fms/simulator sim:check`: jalankan 1 shift penuh di memori (tanpa Redis),
 * hitung turunan dengan interpreter yang sama dengan worker, bandingkan dengan fleets.json > calibration.
 * Opsi: --shift=DS|NS --date=YYYY-MM-DD --random (aktifkan kejadian acak) --strict (exit 1 kalau di luar +-10%)
 * --paired (kotak destination tiruan di sekitar tiap area kerja, cek aturan 2 kotak).
 */
import { applySiteProfile } from '@fms/db'
import { GeofenceIndex, shiftByDate } from '@fms/domain'
import { type OpsEvent, resolveSiteProfileId, type TelemetryV1 } from '@fms/shared'
import { loadRootEnv } from '@fms/shared/config'
import { SimEngine } from './engine'
import { interpreterFromWorld } from './interpreter-factory'
import { geofenceInputsFromFiles, loadWorld, ringDestinations } from './world'

loadRootEnv()
// tanpa DB: profil site dari env SITE_PROFILE (kosong = bka)
applySiteProfile(resolveSiteProfileId(process.env.SITE_PROFILE, null))
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]
const flag = (k: string) => process.argv.includes(`--${k}`)

const world = loadWorld()
const shift = shiftByDate(arg('date') ?? '2026-11-05', (arg('shift') as 'DS' | 'NS') ?? 'DS')
// --paired: pasang kotak destination tiruan (cincin) supaya jalur 2 kotak ikut dicek
const inputs = geofenceInputsFromFiles()
const interp = flag('paired')
  ? interpreterFromWorld(
      world,
      new GeofenceIndex(world.proj, [...inputs, ...ringDestinations(world, inputs)]),
    )
  : interpreterFromWorld(world)
const fleetById = new Map(world.fleets.map((f) => [f.id, f]))
const unitCls = new Map(world.units.map((u) => [u.id, u.class]))

type FleetAgg = {
  rit: number
  payload: number
  total: number[]
  queue: number[]
  load: number[]
  trucks: Set<string>
}
const agg = new Map<string, FleetAgg>()
const suspect: Record<string, number> = {}
let overspeed = 0
// masuk area terlarang per geofence: simulasi normal seharusnya 0 (rute & area kerja menjauhi sump/kolam)
const restricted: Record<string, number> = {}
let idle = 0
const ops: Record<string, number> = {}
const refuels: Record<string, number> = {} // jenis unit @ sumber isi
const opStatus = new Map<string, import('@fms/shared').UnitStatus>()
const buffer: TelemetryV1[] = []
const fuelByUnit = new Map<string, number>()

const engine = new SimEngine(
  world,
  {
    telemetry: (m) => buffer.push(m),
    ops: (e: OpsEvent) => {
      ops[e.type] = (ops[e.type] ?? 0) + 1
      if (e.type === 'status_set') opStatus.set(e.unitId, e.status)
      if (e.type === 'breakdown_reported') opStatus.set(e.unitId, 'breakdown')
      if (e.type === 'refuel_recorded') {
        const k = `${e.unitId.replace(/[\s-]?\d+$/, '')}@${e.source}`
        refuels[k] = (refuels[k] ?? 0) + 1
      }
    },
  },
  {
    seed: Number(process.env.SIM_SEED ?? 42),
    emitIntervalS: 2,
    randomEvents: flag('random'),
    randomWeather: false,
  },
  shift.start.getTime(),
)

const t0 = performance.now()
const totalS = (shift.end.getTime() - shift.start.getTime()) / 1000
let samples = 0
for (let s = 0; s < totalS; s += 60) {
  engine.advance(60)
  buffer.sort((a, b) => a.ts.localeCompare(b.ts))
  for (const m of buffer) {
    samples++
    const u = engine.units.get(m.unitId)
    const f = u?.fleetId ? fleetById.get(u.fleetId) : undefined
    const r = interp.process(m, {
      id: m.unitId,
      cls: unitCls.get(m.unitId) ?? 'dump_truck',
      fleetId: u?.fleetId ?? null,
      opStatus: opStatus.get(m.unitId) ?? 'operating',
      targets: f ? { loadGeofenceId: f.loadGeofenceId, dumpGeofenceId: f.dumpGeofenceId } : undefined,
    })
    if (!r) continue
    for (const g of r.entered)
      if (g.type === 'restricted') {
        const k = `${g.name} (${m.unitId})`
        restricted[k] = (restricted[k] ?? 0) + 1
      }
    if (r.fuel) fuelByUnit.set(m.unitId, (fuelByUnit.get(m.unitId) ?? 0) + r.fuel.usedL)
    if (r.overspeed) {
      overspeed++
      if (flag('verbose'))
        console.info(
          'overspeed',
          m.unitId,
          r.overspeed.zoneRef,
          r.overspeed.speedLimitKmh,
          r.overspeed.maxSpeedKmh.toFixed(0),
          r.overspeed.durationS,
        )
    }
    if (r.idle?.kind === 'idle_start' && flag('verbose'))
      console.info(
        'idle',
        m.unitId,
        r.activity,
        engine.units.get(m.unitId)?.phase,
        m.ts.slice(11, 16),
        r.zones.map((z) => z.id).join(','),
      )
    if (r.idle?.kind === 'idle_start') idle++
    // event C-2 ikut baris suspect: simulasi normal seharusnya 0
    if (r.leftLoaded) suspect.left_dump_loaded = (suspect.left_dump_loaded ?? 0) + 1
    if (r.cycle) {
      if (r.cycle.status !== 'valid') {
        suspect[r.cycle.suspectReason ?? '?'] = (suspect[r.cycle.suspectReason ?? '?'] ?? 0) + 1
        continue
      }
      const fid = u?.fleetId ?? '?'
      const a = agg.get(fid) ?? { rit: 0, payload: 0, total: [], queue: [], load: [], trucks: new Set() }
      a.rit++
      a.payload += r.cycle.measuredPayload ?? 0
      if (r.cycle.queueLoadS != null) a.queue.push(r.cycle.queueLoadS)
      if (r.cycle.loadS != null) a.load.push(r.cycle.loadS)
      a.trucks.add(m.unitId)
      agg.set(fid, a)
    }
    if (r.cycleClose) {
      const fid = u?.fleetId ?? '?'
      agg.get(fid)?.total.push(r.cycleClose.totalS)
    }
  }
  buffer.length = 0
}
const elapsed = (performance.now() - t0) / 1000

/** Median: tahan terhadap siklus yang terpotong ISHOMA atau serah terima shift. */
const avg = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)] as number
}
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0)
let fail = false
const fmt = (n: number, d = 1) => n.toFixed(d).padStart(7)
const verdict = (dev: number) => {
  const ok = Math.abs(dev) <= 10
  if (!ok) fail = true
  return `${dev >= 0 ? '+' : ''}${dev.toFixed(0)}%${ok ? '' : ' !'}`
}

console.info(`\nsim:check ${shift.shiftDate} ${shift.code}: ${samples} sampel, ${elapsed.toFixed(1)} dtk\n`)
console.info('Fleet  Truk  Rit/truk (kal)        CT mnt (kal)          Antri mnt (kal)  Produksi/shift (kal)')
for (const f of world.fleets) {
  const a = agg.get(f.id)
  const c = f.calibration
  if (!a || c.trucks === 0) {
    console.info(`${f.id.padEnd(6)} ${String(c.trucks).padStart(4)}  (tidak aktif)`)
    continue
  }
  const trucks = c.trucks
  const ritPer = a.rit / trucks
  const ct = avg(a.total) / 60
  const ctCal = c.cycle_time_min_no_queue + (c.queue_min_per_cycle_est as number)
  const q = avg(a.queue) / 60
  const perShift = (c.per_shift_est as number) ?? 0
  console.info(
    `${f.id.padEnd(6)} ${String(trucks).padStart(4)} ${fmt(ritPer)} (${fmt(c.ritase_per_truck_per_shift as number)}) ${verdict(pct(ritPer, c.ritase_per_truck_per_shift as number)).padEnd(6)}` +
      ` ${fmt(ct)} (${fmt(ctCal)}) ${verdict(pct(ct, ctCal)).padEnd(6)}` +
      ` ${fmt(q)} (${fmt(c.queue_min_per_cycle_est as number)})` +
      ` ${fmt(a.payload, 0)} (${fmt(perShift, 0)}) ${verdict(pct(a.payload, perShift))}`,
  )
}
const ob = [...agg.entries()]
  .filter(([id]) => world.fleets.find((f) => f.id === id)?.material === 'OB')
  .reduce((s, [, a]) => s + a.payload, 0)
const coal = [...agg.entries()]
  .filter(([id]) => world.fleets.find((f) => f.id === id)?.material === 'COAL')
  .reduce((s, [, a]) => s + a.payload, 0)
for (const f of world.fleets) {
  const a = agg.get(f.id)
  if (!a) continue
  const liter = [...a.trucks, ...(f.loaderId ? [f.loaderId] : [])].reduce(
    (s, id) => s + (fuelByUnit.get(id) ?? 0),
    0,
  )
  const cal = (f.calibration as { fuel_ratio_est?: number | null }).fuel_ratio_est
  console.info(`Fuel ratio ${f.id}: ${(liter / a.payload).toFixed(2)} (kal ${cal ?? '-'})`)
}
console.info(
  `\nTotal OB ${ob.toFixed(0)} BCM (target spec ~11.600), batubara ${coal.toFixed(0)} ton (~1.980)`,
)
console.info(`Overspeed ${overspeed} (target 2 sampai 6), idle ${idle}, suspect ${JSON.stringify(suspect)}`)
console.info(`Masuk area terlarang: ${JSON.stringify(restricted)}`)
console.info(`Event ops: ${JSON.stringify(ops)}`)
console.info(`Isi BBM (unit@sumber): ${JSON.stringify(refuels)}`)
if (fail && flag('strict')) process.exitCode = 1
