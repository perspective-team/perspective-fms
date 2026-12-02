/**
 * Generator histori statistik D-30 sampai awal shift berjalan (docs/05-data-model.md bagian 4).
 * Cepat (bulk insert), deterministik (seed tetap), memakai angka kalibrasi fleets.json + variasi realistis:
 * hujan sore 30 sampai 40% hari, 2 sampai 4 breakdown truk per hari, 3 sampai 8 overspeed per hari,
 * 1 sampai 2 selisih BBM per minggu, pencapaian 85 sampai 105% target. Sumber data `backfill`.
 */

import {
  INITIAL_SCHEDULE,
  shiftAtIn,
  shiftByDateIn,
  simLoginDelayMs,
  siteDate,
  startOfSiteDay,
} from '@fms/domain'
import { createLocator, type SiteGeo } from '@fms/domain/location'
import { isHauler } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { type EquipmentModel, masterFiles, siteFiles } from '@fms/shared/master'
import type { Db } from '../client'
import { simP2h, unitKindOf } from '../repo/sessions'

// ------------------------------------------------------------------- PRNG

export class Rng {
  constructor(private s: number) {}
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next()
  }
  int(a: number, b: number) {
    return Math.floor(this.range(a, b + 1))
  }
  chance(p: number) {
    return this.next() < p
  }
  normal(m = 0, sd = 1) {
    const u = Math.max(1e-12, this.next())
    return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next())
  }
  pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.next() * xs.length)] as T
  }
  /** pilih sesuai bobot (bobot 0 tidak pernah terpilih) */
  weighted<T>(xs: readonly T[], w: (x: T) => number): T {
    let r = this.next() * xs.reduce((a, x) => a + w(x), 0)
    for (const x of xs) {
      r -= w(x)
      if (r < 0) return x
    }
    return xs.at(-1) as T
  }
}

/** Contoh keterangan operator per kategori breakdown (sebagian breakdown histori diisi, seperti laporan tablet). */
const BD_NOTES: Record<string, string[]> = {
  B01: ['Ban belakang kiri bocor, kena batu tajam', 'Ban depan kanan kempes', 'Ban pecah di tanjakan'],
  B02: [
    'Mesin overheat, indikator suhu merah',
    'Mesin mati mendadak, tidak bisa distarter',
    'Asap hitam tebal dari knalpot',
  ],
  B03: ['Selang hidrolik bocor di dump body', 'Dump body tidak mau naik penuh', 'Oli hidrolik rembes'],
  B04: ['Lampu kerja mati semua', 'Aki lemah, susah distarter', 'Panel indikator error'],
  B05: ['Gigi susah masuk', 'Transmisi bunyi kasar saat pindah gigi'],
  B06: ['Rem kurang pakem di turunan', 'Angin rem bocor'],
  B08: ['Senggolan ringan dengan LV di simpang, tidak ada korban'],
  B09: ['AC kabin mati', 'Wiper rusak, visibilitas terganggu', 'Kaca spion pecah'],
}

const MIN = 60_000
const H = 3_600_000

type Interval = {
  unitId: string
  status: string
  activity: string | null
  reason: string | null
  start: number
  end: number
  operatorId: string | null
}

export type HistoryCounts = Record<string, number>

export async function seedHistory(
  sql: Db,
  opts: { days: number; seed: number; now?: Date },
): Promise<HistoryCounts> {
  const cfg = loadSiteConfig()
  const rng = new Rng(opts.seed * 7919 + 13)
  const now = opts.now ?? new Date()
  // histori seed selalu memakai jadwal shift awal (sebelum perubahan jam shift apa pun)
  const cutoff = shiftAtIn(INITIAL_SCHEDULE, now).start.getTime() // shift berjalan diisi simulator (warm-up)
  const from = shiftByDateIn(
    INITIAL_SCHEDULE,
    siteDate(new Date(cutoff - opts.days * 86_400_000)),
    'DS',
  ).start.getTime()

  const models = new Map<string, EquipmentModel>(masterFiles.equipmentModels().map((m) => [m.id, m]))
  const units = masterFiles.units()
  // LV mekanik profil aktif (bka: LV-02; wbn tidak memantau LV, jadi breakdown histori tanpa unit mekanik)
  const mechanicLv =
    units.find((u) => u.role === 'mechanic')?.id ?? units.find((u) => u.class === 'light_vehicle')?.id ?? null
  const ops = masterFiles.operators()
  const opProfile = new Map([...ops.operators, ...ops.staff].map((o) => [o.id, o]))
  const fleets = masterFiles.fleets().filter((f) => f.active)
  const cats = masterFiles.breakdownCategories()
  const unitById = new Map(units.map((u) => [u.id, u]))

  // geometri untuk lokasi overspeed & breakdown
  type F = { properties: Record<string, unknown>; geometry: { coordinates: number[][] | number[] } }
  const segs = siteFiles.roadNetwork().features as F[]
  const geo: SiteGeo = {
    segments: siteFiles.roadNetwork().features,
    nodes: siteFiles.roadNodes().features,
    geofences: siteFiles.geofences().features,
  } as SiteGeo
  const locator = createLocator(geo)
  const fastSegs = segs.filter((s) => (s.properties.speed_limit_kmh as number) >= 30)
  const pointOn = (s: F): [number, number] => {
    const c = s.geometry.coordinates as number[][]
    const i = rng.int(0, c.length - 2)
    const a = c[i] as number[]
    const b = c[i + 1] as number[]
    const t = rng.next()
    return [(a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t, (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t]
  }

  const intervals: Interval[] = []
  const cycles: Record<string, unknown>[] = []
  const fuel = new Map<
    string,
    { used: number; engine: number; idle: number; idleFuel: number; working: number; dist: number }
  >()
  const breakdowns: Record<string, unknown>[] = []
  const overspeeds: Record<string, unknown>[] = []
  const refuels: Record<string, unknown>[] = []
  const weather: Record<string, unknown>[] = []
  const alerts: {
    a: Record<string, unknown>
    acts: { ts: number; actor: string; action: string; note: string | null }[]
  }[] = []

  const addFuel = (
    unitId: string,
    start: number,
    end: number,
    lph: number,
    idle: boolean,
    speedKmh: number,
  ) => {
    // pecah per jam
    let t = start
    while (t < end) {
      const hour = Math.floor(t / H) * H
      const seg = Math.min(end, hour + H) - t
      const key = `${unitId}|${hour}`
      const f = fuel.get(key) ?? { used: 0, engine: 0, idle: 0, idleFuel: 0, working: 0, dist: 0 }
      const used = (lph * seg) / H
      f.used += used
      f.engine += seg / 1000
      if (idle) {
        f.idle += seg / 1000
        f.idleFuel += used
      } else f.working += seg / 1000
      f.dist += (speedKmh / 3.6) * (seg / 1000)
      fuel.set(key, f)
      t += seg
    }
  }

  const ishoma = cfg.schedule.ishoma
  /** BBM terbakar sejak isi terakhir per truk (berlanjut antar shift), mulai acak */
  const sinceRefuel = new Map<string, number>()

  for (let shiftStart = from; shiftStart < cutoff; ) {
    const shift = shiftAtIn(INITIAL_SCHEDULE, new Date(shiftStart))
    const sEnd = Math.min(shift.end.getTime(), cutoff)
    const crew = shift.code === 'DS' ? 'A' : 'B'
    const dayIdx = Math.floor((shiftStart - from) / 86_400_000)
    // efisiensi shift: pencapaian 85 sampai 105% target
    const eff = rng.range(0.9, 1.06)

    // hujan sore (shift siang) 35% hari, hujan malam 15%; hujan lebat lebih lama (produksi harian tidak rata)
    let rain: [number, number] | null = null
    if (rng.chance(shift.code === 'DS' ? 0.35 : 0.15)) {
      const heavy = rng.chance(0.4)
      const rs = shiftStart + (shift.code === 'DS' ? rng.range(7.5, 9.5) : rng.range(1, 8)) * H // siang 13.30 sampai 15.30
      rain = [rs, rs + (heavy ? rng.range(2, 4) : rng.range(0.75, 1.75)) * H]
      weather.push({
        started_at: new Date(rain[0]).toISOString(),
        ended_at: new Date(rain[1]).toISOString(),
        condition: heavy ? 'hujan_lebat' : 'hujan_ringan',
        rainfall_mm: Math.round((heavy ? rng.range(15, 45) : rng.range(3, 12)) * 10) / 10,
      })
    }
    // tindakan perbaikan contoh (bawah): sejak dibuat, antri muat berkurang dan ban bocor makin jarang
    const afterQueueFix = shiftStart >= cutoff - 9 * 86_400_000
    const afterRoadFix = shiftStart >= cutoff - 12 * 86_400_000
    // ISHOMA grup
    const ish = ishoma.find((x) => x.shift === shift.code)
    const ishStart = (() => {
      if (!ish) return null
      const [h, m] = ish.window[0].split(':').map(Number)
      // jam ISHOMA di zona site profil aktif (Indonesia tanpa jam musim panas: hari = 24 jam)
      let t = startOfSiteDay(new Date(shiftStart)).getTime() + ((h ?? 0) * 60 + (m ?? 0)) * 60_000
      if (t < shiftStart) t += 86_400_000
      return t
    })()

    // breakdown hari ini: 2 sampai 4 truk (dibagi 2 shift)
    const bdTrucks = new Set<string>()
    const nBd = rng.int(1, 2)
    const allTrucks = fleets.flatMap((f) => f.initial_trucks)
    for (let i = 0; i < nBd; i++) bdTrucks.add(rng.pick(allTrucks))

    for (const f of fleets) {
      const cal = f.calibration
      const queueEst =
        ((cal as { queue_min_per_cycle_est?: number }).queue_min_per_cycle_est ?? 0) *
        MIN *
        (afterQueueFix ? 0.7 : 1)
      const loader = unitById.get(f.loader_id)
      const material = f.material
      f.initial_trucks.forEach((tid, idx) => {
        const u = unitById.get(tid)
        if (!u) return
        const model = models.get(u.model_id)
        const opId = u.operators[crew]
        const nominal = model?.payload?.[material] ?? 24
        const group = idx % 2
        const breaks: [number, number, string, string][] = [] // [start, end, status, reason]
        breaks.push([shiftStart, shiftStart + 30 * MIN, 'standby', 'S04'])
        if (ishStart)
          breaks.push([ishStart + group * 60 * MIN, ishStart + (group + 1) * 60 * MIN, 'standby', 'S03'])
        if (rain) breaks.push([rain[0], rain[1], 'standby', 'S01'])
        let bdInfo: { start: number; end: number; cat: (typeof cats)[number] } | null = null
        if (bdTrucks.has(tid)) {
          const cat = rng.weighted(
            cats,
            (c) => c.weight_truck * (afterRoadFix && c.code === 'B01' ? 0.35 : 1),
          )
          const start = shiftStart + rng.range(1.5, 9) * H
          const dur = rng.range(cat.mttr_min[0], cat.mttr_min[1]) * MIN + rng.range(15, 35) * MIN
          bdInfo = { start, end: Math.min(sEnd, start + dur), cat }
          breaks.push([bdInfo.start, bdInfo.end, 'breakdown', ''])
        }
        breaks.sort((a, b) => a[0] - b[0])
        const blocked = (t: number) => breaks.find((b) => t >= b[0] && t < b[1])

        let t = shiftStart
        let fuelLevelSinceRefuel = sinceRefuel.get(tid) ?? rng.range(0, (model?.tank_l ?? 600) * 0.6)
        while (t < sEnd) {
          const b = blocked(t)
          if (b) {
            const end = Math.min(b[1], sEnd)
            intervals.push({
              unitId: tid,
              status: b[2],
              activity: b[2] === 'breakdown' ? null : 'parked',
              reason: b[3] || null,
              start: t,
              end,
              operatorId: opId,
            })
            addFuel(tid, t, end, b[2] === 'breakdown' ? 0 : (model?.fuel?.idle_lph ?? 8) * 0.4, true, 0)
            t = end
            continue
          }
          // satu ritase: antri, muat, angkut, antri buang, buang, kembali
          const scale = rng.normal(1, 0.06) / eff
          const qLoad = Math.max(
            0,
            queueEst * rng.range(0.4, 1.6) + (cal.match_factor < 0.85 ? 0 : rng.range(0, 1.2) * MIN),
          )
          const load = cal.load_min * MIN * rng.normal(1, 0.08)
          const haul = cal.haul_loaded_min * MIN * scale
          const qDump = rng.chance(0.25) ? rng.range(0.3, 2.5) * MIN : 0
          const dump = cal.dump_min * MIN * rng.normal(1, 0.1)
          const ret = cal.return_empty_min * MIN * scale + (rng.chance(0.45) ? rng.range(1.5, 4) * MIN : 0)
          const total = qLoad + load + haul + qDump + dump + ret
          // ritase terpotong jeda berikutnya: hentikan sebelum jeda
          const nextBreak = breaks.find((x) => x[0] > t)
          if (t + total > sEnd || (nextBreak && t + total > nextBreak[0])) {
            const until = Math.min(sEnd, nextBreak ? nextBreak[0] : sEnd)
            intervals.push({
              unitId: tid,
              status: 'operating',
              activity: 'travel',
              reason: null,
              start: t,
              end: until,
              operatorId: opId,
            })
            addFuel(tid, t, until, (model?.fuel?.working_lph ?? 30) * 0.8, false, 25)
            t = until
            continue
          }
          const tq = t
          const tl = tq + qLoad
          const tle = tl + load
          const tda = tle + haul
          const tds = tda + qDump
          const tde = tds + dump
          const tce = tde + ret
          const push = (status: string, activity: string, reason: string | null, a: number, z: number) => {
            if (z - a > 1000)
              intervals.push({ unitId: tid, status, activity, reason, start: a, end: z, operatorId: opId })
          }
          push('delay', 'queue_load', 'D01', tq, tl)
          push('operating', 'loading', null, tl, tle)
          push('operating', 'hauling', null, tle, tda)
          push('delay', 'queue_dump', 'D02', tda, tds)
          push('operating', 'dumping', null, tds, tde)
          push('operating', 'returning', null, tde, tce)
          const wl = model?.fuel?.working_lph ?? 30
          const il = model?.fuel?.idle_lph ?? 7
          addFuel(tid, tq, tl, il, true, 0)
          addFuel(tid, tl, tle, il + (wl - il) * 0.4, false, 0)
          addFuel(tid, tle, tda, wl * 1.35, false, ((cal.haul_km * 1000) / (haul / 1000)) * 3.6)
          addFuel(tid, tda, tds, il, true, 0)
          addFuel(tid, tds, tde, wl * 0.9, false, 0)
          addFuel(tid, tde, tce, wl * 0.85, false, ((cal.haul_km * 1000) / (ret / 1000)) * 3.6)
          const cycleFuel =
            (il * (qLoad + qDump) +
              (il + (wl - il) * 0.4) * load +
              wl * 1.35 * haul +
              wl * 0.9 * dump +
              wl * 0.85 * ret) /
            H
          fuelLevelSinceRefuel += cycleFuel
          const suspect = rng.chance(0.012)
          const payload = Math.round(nominal * Math.min(1.08, Math.max(0.9, rng.normal(1, 0.04))) * 100) / 100
          const sh = shiftAtIn(INITIAL_SCHEDULE, new Date(tde))
          cycles.push({
            unit_id: tid,
            operator_id: opId,
            loader_unit_id: f.loader_id,
            fleet_id: f.id,
            material_code: material,
            load_geofence_id: f.load_geofence,
            dump_geofence_id: f.dump_geofence,
            shift_date: sh.shiftDate,
            shift_code: sh.code,
            queue_load_at: new Date(tq).toISOString(),
            load_start_at: new Date(tl).toISOString(),
            load_end_at: new Date(tle).toISOString(),
            dump_arrive_at: new Date(tda).toISOString(),
            dump_start_at: new Date(tds).toISOString(),
            dump_end_at: new Date(tde).toISOString(),
            cycle_end_at: new Date(tce).toISOString(),
            queue_load_s: Math.round(qLoad / 1000),
            load_s: Math.round(load / 1000),
            haul_s: Math.round(haul / 1000),
            queue_dump_s: Math.round(qDump / 1000),
            dump_s: Math.round(dump / 1000),
            return_s: Math.round(ret / 1000),
            total_s: Math.round(total / 1000),
            payload,
            payload_source: model?.payload_source ?? 'nominal',
            distance_loaded_m: Math.round(cal.haul_km * 1000),
            distance_empty_m: Math.round(cal.haul_km * 1000),
            fuel_l: Math.round(cycleFuel * 100) / 100,
            status: suspect ? 'suspect' : 'valid',
            suspect_reason: suspect
              ? rng.pick(['dwell_too_short', 'load_without_dump', 'cycle_too_long'])
              : null,
            source: 'backfill',
          })
          // isi BBM kalau sudah > 70% tangki
          if (model?.tank_l && fuelLevelSinceRefuel > model.tank_l * 0.7) {
            const anomaly = rng.chance(1.5 / (7 * 26))
            const consumed = fuelLevelSinceRefuel
            const liters = anomaly ? consumed / (1 - rng.range(0.08, 0.2)) : consumed * rng.normal(1, 0.012)
            const dev = ((liters - consumed) / liters) * 100
            refuels.push({
              unit_id: tid,
              ts: new Date(tce).toISOString(),
              liters: Math.round(liters * 10) / 10,
              source: 'FS',
              hm: null,
              fuelman: 'Fuelman FS',
              consumed_since_prev_l: Math.round(consumed * 10) / 10,
              deviation_pct: Math.round(dev * 100) / 100,
            })
            if (Math.abs(dev) > cfg.rules.fuel.refuel_reconciliation_pct) {
              alerts.push({
                a: {
                  type: 'fuel_anomaly',
                  severity: 'warning',
                  unit_id: tid,
                  ref_table: 'refuel_event',
                  title: `Selisih BBM ${tid}: ${dev.toFixed(1).replace('.', ',')}%`,
                  message: `Isi ulang ${Math.round(liters)} L, terbakar menurut flow meter ${Math.round(consumed)} L sejak isi sebelumnya.`,
                  location_label: 'Fuel Station',
                  target_roles: ['dispatcher', 'maintenance', 'manager'],
                  status: 'resolved',
                  created_at: new Date(tce).toISOString(),
                  payload: { liters: Math.round(liters), consumed: Math.round(consumed), deviationPct: dev },
                },
                acts: [
                  { ts: tce, actor: 'system', action: 'created', note: null },
                  {
                    ts: tce + rng.range(10, 60) * MIN,
                    actor: 'maintenance',
                    action: 'acknowledged',
                    note: null,
                  },
                  {
                    ts: tce + rng.range(2, 8) * H,
                    actor: 'maintenance',
                    action: 'resolved',
                    note: 'Sudah dicek dengan fuelman, catatan isi diperbaiki.',
                  },
                ],
              })
            }
            fuelLevelSinceRefuel = 0
          }
          t = tce
        }
        sinceRefuel.set(tid, fuelLevelSinceRefuel)

        // breakdown resolved + alert
        if (bdInfo) {
          const p = pointOn(rng.pick(fastSegs))
          const loc = locator.describe(p[0], p[1]).label
          const ack = bdInfo.start + rng.range(1, 6) * MIN
          const disp = ack + rng.range(2, 8) * MIN
          const arr = disp + rng.range(8, 20) * MIN
          breakdowns.push({
            unit_id: tid,
            operator_id: opId,
            category_code: bdInfo.cat.code,
            description:
              BD_NOTES[bdInfo.cat.code] && rng.chance(0.7) ? rng.pick(BD_NOTES[bdInfo.cat.code] ?? []) : null,
            source: 'backfill',
            status: 'resolved',
            location_label: loc,
            lon: p[0],
            lat: p[1],
            reported_at: new Date(bdInfo.start).toISOString(),
            acknowledged_at: new Date(ack).toISOString(),
            mechanic_dispatched_at: new Date(disp).toISOString(),
            mechanic_arrived_at: new Date(Math.min(arr, bdInfo.end)).toISOString(),
            resolved_at: new Date(bdInfo.end).toISOString(),
            assigned_to: mechanicLv,
            acknowledged_by: 'dispatcher',
          })
          alerts.push({
            a: {
              type: 'breakdown',
              severity: 'critical',
              unit_id: tid,
              ref_table: 'breakdown',
              title: `${tid} breakdown: ${bdInfo.cat.name}`,
              message: 'Dilaporkan dari tablet operator.',
              location_label: loc,
              lon: p[0],
              lat: p[1],
              target_roles: ['dispatcher', 'maintenance'],
              status: 'resolved',
              created_at: new Date(bdInfo.start).toISOString(),
              payload: { categoryCode: bdInfo.cat.code },
            },
            acts: [
              { ts: bdInfo.start, actor: tid, action: 'created', note: null },
              { ts: ack, actor: 'dispatcher', action: 'acknowledged', note: null },
              { ts: disp, actor: 'dispatcher', action: 'assigned', note: 'Ditugaskan ke LV-02 Mekanik' },
              { ts: bdInfo.end, actor: 'dispatcher', action: 'resolved', note: null },
            ],
          })
        }
      })

      // excavator: operasi kecuali jeda, kerja vs nunggu dari match factor
      if (loader) {
        const lm = models.get(loader.model_id)
        const busy = Math.min(1, cal.match_factor)
        const segsL: [number, number, string, string | null, string | null][] = [
          [shiftStart, shiftStart + 30 * MIN, 'standby', 'S04', 'parked'],
        ]
        if (ishStart) segsL.push([ishStart, ishStart + 60 * MIN, 'standby', 'S03', 'parked'])
        if (rain) segsL.push([rain[0], rain[1], 'standby', 'S01', 'parked'])
        segsL.sort((a, b) => a[0] - b[0])
        let t = shiftStart
        for (const s of segsL) {
          if (s[0] > t) {
            intervals.push({
              unitId: loader.id,
              status: 'operating',
              activity: 'loading',
              reason: null,
              start: t,
              end: Math.min(s[0], sEnd),
              operatorId: loader.operators[crew],
            })
            addFuel(
              loader.id,
              t,
              Math.min(s[0], sEnd),
              (lm?.fuel?.idle_lph ?? 10) +
                ((lm?.fuel?.working_lph ?? 60) - (lm?.fuel?.idle_lph ?? 10)) * (0.35 + 0.95 * busy),
              false,
              0,
            )
          }
          const st = Math.max(s[0], t)
          if (st < Math.min(s[1], sEnd)) {
            intervals.push({
              unitId: loader.id,
              status: s[2],
              activity: s[4],
              reason: s[3],
              start: st,
              end: Math.min(s[1], sEnd),
              operatorId: loader.operators[crew],
            })
            addFuel(loader.id, st, Math.min(s[1], sEnd), (lm?.fuel?.idle_lph ?? 10) * 0.4, true, 0)
          }
          t = Math.max(t, Math.min(s[1], sEnd))
        }
        if (t < sEnd) {
          intervals.push({
            unitId: loader.id,
            status: 'operating',
            activity: 'loading',
            reason: null,
            start: t,
            end: sEnd,
            operatorId: loader.operators[crew],
          })
          addFuel(
            loader.id,
            t,
            sEnd,
            (lm?.fuel?.idle_lph ?? 10) +
              ((lm?.fuel?.working_lph ?? 60) - (lm?.fuel?.idle_lph ?? 10)) * (0.35 + 0.95 * busy),
            false,
            0,
          )
        }
      }
    }

    // overspeed hari ini (dibagi 2 shift): 3 sampai 8 per hari, operator agresif lebih sering
    const nOvs = rng.int(1, 4)
    const driverUnits = fleets.flatMap((f) => f.initial_trucks)
    const weights = driverUnits.map((id) => {
      const op = opProfile.get(unitById.get(id)?.operators[crew] ?? '')
      return { item: id, weight: op?.sim_profile?.driving_style === 'agresif' ? 5 : 1 }
    })
    const totalW = weights.reduce((a, b) => a + b.weight, 0)
    for (let i = 0; i < nOvs; i++) {
      let r = rng.next() * totalW
      const unitId =
        weights.find((w) => {
          r -= w.weight
          return r <= 0
        })?.item ??
        driverUnits[0] ??
        'DT-101'
      const seg = rng.pick(fastSegs)
      const limit = seg.properties.speed_limit_kmh as number
      const over = rng.chance(0.65)
        ? rng.range(3.5, 10)
        : rng.chance(0.85)
          ? rng.range(10, 20)
          : rng.range(20, 26)
      const max = limit + over
      const p = pointOn(seg)
      const st = shiftStart + rng.range(0.6, 11.5) * H
      if (st >= sEnd) continue
      const dur = rng.int(5, 16)
      const severity = over <= 10 ? 'minor' : over <= 20 ? 'major' : 'critical'
      const opId = unitById.get(unitId)?.operators[crew] ?? null
      const loc = locator.describe(p[0], p[1]).label
      const status =
        dayIdx < opts.days - 3
          ? rng.pick(['closed', 'coached', 'closed'])
          : rng.pick(['new', 'acknowledged', 'coached'])
      overspeeds.push({
        unit_id: unitId,
        operator_id: opId,
        started_at: new Date(st).toISOString(),
        ended_at: new Date(st + dur * 1000).toISOString(),
        duration_s: dur,
        max_speed_kmh: Math.round(max * 10) / 10,
        avg_speed_kmh: Math.round((limit + over * 0.7) * 10) / 10,
        speed_limit_kmh: limit,
        severity,
        zone_ref: seg.properties.id,
        location_label: loc,
        lon: p[0],
        lat: p[1],
        status,
        handled_by: status === 'new' ? null : 'safety',
        handled_at: status === 'new' ? null : new Date(st + rng.range(0.5, 6) * H).toISOString(),
        notes: status === 'coached' ? 'Operator sudah dibina, paham batas speed di ruas ini.' : null,
      })
      alerts.push({
        a: {
          type: 'overspeed',
          severity: severity === 'critical' ? 'critical' : 'warning',
          unit_id: unitId,
          ref_table: 'overspeed_event',
          title: `Overspeed ${unitId}: ${Math.round(max)} km/jam di batas ${limit}`,
          message: `${dur} detik di atas batas.`,
          location_label: loc,
          lon: p[0],
          lat: p[1],
          target_roles: ['safety', 'dispatcher'],
          status: status === 'new' ? 'open' : 'resolved',
          created_at: new Date(st + dur * 1000).toISOString(),
          payload: { severity, maxSpeedKmh: max, limitKmh: limit, operatorId: opId },
        },
        acts:
          status === 'new'
            ? [{ ts: st + dur * 1000, actor: 'system', action: 'created', note: null }]
            : [
                { ts: st + dur * 1000, actor: 'system', action: 'created', note: null },
                { ts: st + rng.range(3, 30) * MIN, actor: 'safety', action: 'acknowledged', note: null },
                {
                  ts: st + rng.range(1, 6) * H,
                  actor: 'safety',
                  action: 'resolved',
                  note: 'Ditindaklanjuti tim safety.',
                },
              ],
      })
    }
    shiftStart = shift.end.getTime()
  }

  // unit support & LV: operasi sepanjang shift kecuali S04 (cukup untuk model waktu)
  // hauler & excavator diisi lewat fleet di atas; wheel loader cuma kalau jadi alat muat fleet aktif
  const fleetUnit = (x: { id: string; class: string }) =>
    isHauler(x.class) || x.class === 'excavator' || fleets.some((f) => f.loader_id === x.id)
  for (const u of units.filter((x) => !fleetUnit(x))) {
    for (let s = from; s < cutoff; ) {
      const sh = shiftAtIn(INITIAL_SCHEDULE, new Date(s))
      const e = Math.min(sh.end.getTime(), cutoff)
      const op = u.operators[sh.code === 'DS' ? 'A' : 'B']
      intervals.push({
        unitId: u.id,
        status: 'standby',
        activity: 'parked',
        reason: 'S04',
        start: s,
        end: s + 30 * MIN,
        operatorId: op,
      })
      intervals.push({
        unitId: u.id,
        status: 'operating',
        activity: u.class === 'dozer' ? 'working' : 'travel',
        reason: null,
        start: s + 30 * MIN,
        end: e,
        operatorId: op,
      })
      const m = models.get(u.model_id)
      if (m?.fuel)
        addFuel(u.id, s + 30 * MIN, e, m.fuel.working_lph * 0.6, false, u.class === 'dozer' ? 2 : 15)
      s = sh.end.getTime()
    }
  }

  // ------------------------------------------------- sesi operator simulasi
  // Tiap shift histori, operator roster unit bertablet "absen" dengan jeda login yang sama dengan simulator.
  // RNG sendiri supaya histori lama (ritase, BBM, kejadian) tidak bergeser. Ringkasan dihitung dari array yang
  // sama dengan aturan `sessionSummary` (dijaga history.test.ts).
  const materialUnit = new Map(
    (await sql<{ code: string; unit: string }[]>`SELECT code, unit FROM material`).map((m) => [
      m.code,
      m.unit,
    ]),
  )
  const sessionRows = buildSimSessions({
    units,
    intervals,
    cycles: cycles as unknown as SimCycle[],
    materialUnit,
    from,
    cutoff,
    rng: new Rng(opts.seed * 7919 + 101),
  })

  // -------------------------------------------------------------- tulis
  const counts: HistoryCounts = {}
  for (let i = 0; i < sessionRows.length; i += 2000) {
    await sql.unsafe(
      `INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout,
         p2h, end_reason, summary, source)
       SELECT unit_id, operator_id, shift_date, shift_code, login_at, logout_at, NULL, NULL, p2h, 'shift_end', summary, 'sim'
       FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, shift_date date, shift_code text,
         login_at timestamptz, logout_at timestamptz, p2h jsonb, summary jsonb)`,
      [sessionRows.slice(i, i + 2000)] as never,
    )
  }
  counts.operator_session = sessionRows.length
  const stateRows = intervals
    .filter((i) => i.end > i.start)
    .map((i) => {
      const sh = shiftAtIn(INITIAL_SCHEDULE, new Date(i.start))
      return {
        unit_id: i.unitId,
        status: i.status,
        activity: i.activity,
        reason_code: i.reason,
        started_at: new Date(i.start).toISOString(),
        ended_at: new Date(i.end).toISOString(),
        source: 'backfill',
        operator_id: i.operatorId,
        shift_date: sh.shiftDate,
        shift_code: sh.code,
      }
    })
  for (let i = 0; i < stateRows.length; i += 5000) {
    await sql.unsafe(
      `INSERT INTO unit_state_log (unit_id, status, activity, reason_code, started_at, ended_at, source, operator_id, shift_date, shift_code)
       SELECT unit_id, status, activity, reason_code, started_at, ended_at, source, operator_id, shift_date, shift_code
       FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, status text, activity text, reason_code text, started_at timestamptz,
         ended_at timestamptz, source text, operator_id text, shift_date date, shift_code text)`,
      [stateRows.slice(i, i + 5000)] as never,
    )
  }
  counts.unit_state_log = stateRows.length

  for (let i = 0; i < cycles.length; i += 4000) {
    await sql.unsafe(
      `INSERT INTO cycle (unit_id, operator_id, loader_unit_id, fleet_id, material_code, load_geofence_id, dump_geofence_id,
         shift_date, shift_code, queue_load_at, load_start_at, load_end_at, dump_arrive_at, dump_start_at, dump_end_at, cycle_end_at,
         queue_load_s, load_s, haul_s, queue_dump_s, dump_s, return_s, total_s, payload, payload_source, distance_loaded_m,
         distance_empty_m, fuel_l, status, suspect_reason, source)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, loader_unit_id text, fleet_id text,
         material_code text, load_geofence_id text, dump_geofence_id text, shift_date date, shift_code text, queue_load_at timestamptz,
         load_start_at timestamptz, load_end_at timestamptz, dump_arrive_at timestamptz, dump_start_at timestamptz,
         dump_end_at timestamptz, cycle_end_at timestamptz, queue_load_s int, load_s int, haul_s int, queue_dump_s int, dump_s int,
         return_s int, total_s int, payload numeric, payload_source text, distance_loaded_m int, distance_empty_m int,
         fuel_l numeric, status text, suspect_reason text, source text)`,
      [cycles.slice(i, i + 4000)] as never,
    )
  }
  counts.cycle = cycles.length

  const fuelRows = [...fuel.entries()].map(([k, f]) => {
    const [unitId, hour] = k.split('|')
    const model = models.get(unitById.get(unitId ?? '')?.model_id ?? '')
    const ret = model?.fuel?.return_ratio ?? 0.55
    const inL = f.used / (1 - ret)
    return {
      unit_id: unitId,
      hour_start: new Date(Number(hour)).toISOString(),
      fuel_in_l: Math.round(inL * 100) / 100,
      fuel_out_l: Math.round((inL - f.used) * 100) / 100,
      fuel_used_l: Math.round(f.used * 100) / 100,
      engine_s: Math.round(f.engine),
      idle_s: Math.round(f.idle),
      idle_fuel_l: Math.round(f.idleFuel * 100) / 100,
      working_s: Math.round(f.working),
      distance_m: Math.round(f.dist),
    }
  })
  for (let i = 0; i < fuelRows.length; i += 5000) {
    await sql.unsafe(
      `INSERT INTO fuel_hourly SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, hour_start timestamptz,
         fuel_in_l numeric, fuel_out_l numeric, fuel_used_l numeric, engine_s int, idle_s int, idle_fuel_l numeric, working_s int, distance_m int)
       ON CONFLICT (unit_id, hour_start) DO NOTHING`,
      [fuelRows.slice(i, i + 5000)] as never,
    )
  }
  counts.fuel_hourly = fuelRows.length

  await sql.unsafe(
    `INSERT INTO refuel_event (unit_id, ts, liters, source, hm, fuelman, consumed_since_prev_l, deviation_pct)
     SELECT unit_id, ts, liters, source, hm, fuelman, consumed_since_prev_l, deviation_pct FROM jsonb_to_recordset($1::jsonb)
     AS x(unit_id text, ts timestamptz, liters numeric, source text, hm numeric, fuelman text, consumed_since_prev_l numeric, deviation_pct numeric)`,
    [refuels] as never,
  )
  counts.refuel_event = refuels.length

  await sql.unsafe(
    `INSERT INTO breakdown (unit_id, operator_id, category_code, description, source, status, location_label, geom, reported_at,
       acknowledged_at, mechanic_dispatched_at, mechanic_arrived_at, resolved_at, assigned_to, acknowledged_by)
     SELECT unit_id, operator_id, category_code, description, source, status, location_label, ST_SetSRID(ST_MakePoint(lon, lat), 4326),
       reported_at, acknowledged_at, mechanic_dispatched_at, mechanic_arrived_at, resolved_at, assigned_to, acknowledged_by
     FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, category_code text, description text, source text,
       status text, location_label text, lon float8, lat float8, reported_at timestamptz, acknowledged_at timestamptz,
       mechanic_dispatched_at timestamptz, mechanic_arrived_at timestamptz, resolved_at timestamptz, assigned_to text, acknowledged_by text)`,
    [breakdowns] as never,
  )
  counts.breakdown = breakdowns.length
  await backfillHistoryHm(sql)

  await sql.unsafe(
    `INSERT INTO overspeed_event (unit_id, operator_id, started_at, ended_at, duration_s, max_speed_kmh, avg_speed_kmh, speed_limit_kmh,
       severity, zone_ref, location_label, geom, status, handled_by, handled_at, notes)
     SELECT unit_id, operator_id, started_at, ended_at, duration_s, max_speed_kmh, avg_speed_kmh, speed_limit_kmh, severity, zone_ref,
       location_label, ST_SetSRID(ST_MakePoint(lon, lat), 4326), status, handled_by, handled_at, notes
     FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, started_at timestamptz, ended_at timestamptz,
       duration_s int, max_speed_kmh real, avg_speed_kmh real, speed_limit_kmh smallint, severity text, zone_ref text,
       location_label text, lon float8, lat float8, status text, handled_by text, handled_at timestamptz, notes text)`,
    [overspeeds] as never,
  )
  counts.overspeed_event = overspeeds.length

  // alert + aktivitas (ref_id dihubungkan ke baris breakdown/overspeed/refuel via urutan waktu & unit)
  for (const { a, acts } of alerts) {
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO alert (type, severity, unit_id, ref_table, ref_id, title, message, location_label, geom, target_roles, status,
                         created_at, acknowledged_at, acknowledged_by, resolved_at, resolved_by, payload)
      VALUES (${a.type as string}, ${a.severity as string}, ${a.unit_id as string}, ${a.ref_table as string},
        (SELECT id FROM ${sql(a.ref_table as string)} WHERE unit_id = ${a.unit_id as string}
           AND ${sql(a.ref_table === 'breakdown' ? 'reported_at' : a.ref_table === 'overspeed_event' ? 'ended_at' : 'ts')} = ${new Date(a.created_at as string)} LIMIT 1),
        ${a.title as string}, ${a.message as string}, ${a.location_label as string},
        ${a.lon != null ? sql`ST_SetSRID(ST_MakePoint(${a.lon as number}, ${a.lat as number}), 4326)` : sql`NULL`},
        ${a.target_roles as string[]}::text[], ${a.status as string}, ${new Date(a.created_at as string)},
        ${acts[1] ? new Date(acts[1].ts) : null}, ${acts[1] && acts[1].actor !== 'system' ? acts[1].actor : null},
        ${a.status === 'resolved' && acts.at(-1) ? new Date((acts.at(-1) as { ts: number }).ts) : null},
        ${a.status === 'resolved' ? ((acts.at(-1) as { actor: string }).actor === 'system' ? null : (acts.at(-1) as { actor: string }).actor) : null},
        ${sql.json(a.payload as never)})
      RETURNING id`
    if (!row) continue
    await sql`INSERT INTO alert_activity ${sql(acts.map((x) => ({ alertId: row.id, ts: new Date(x.ts), actor: x.actor, action: x.action, note: x.note })))}`
  }
  counts.alert = alerts.length

  if (weather.length > 0) {
    await sql.unsafe(
      `INSERT INTO weather_log (started_at, ended_at, condition, rainfall_mm)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(started_at timestamptz, ended_at timestamptz, condition text, rainfall_mm numeric)`,
      [weather] as never,
    )
  }
  counts.weather_log = weather.length

  // 3 contoh tindakan perbaikan (Ringkasan > Pareto kendala): baseline angka contoh, jendela 7 hari.
  // day(n) = n hari sebelum shift berjalan (negatif = ke depan): dikerjakan, selesai, terbuka lewat tempo
  const day = (n: number) => new Date(cutoff - n * 86_400_000)
  const actions = [
    {
      key: 'dc:D01',
      label: 'Antri muat',
      title: 'Tambah excavator cadangan di front OB',
      pic: 'Hendra (Supervisor Pit)',
      created: 9,
      done: null,
      due: -3,
      baseline: 46.5,
    },
    {
      key: 'bd:B01',
      label: 'Ban pecah / bocor',
      title: 'Grading ulang jalan hauling KM 3 sampai KM 5',
      pic: 'Agus (Road maintenance)',
      created: 12,
      done: 4,
      due: 6,
      baseline: 18,
    },
    {
      key: 'dc:D02',
      label: 'Antri buang',
      title: 'Tambah dozer perata di Disposal Barat jam sibuk',
      pic: 'Rudi (Pit control)',
      created: 3,
      done: null,
      due: 1,
      baseline: 9.5,
    },
  ]
  // baseline = jam kendala 7 hari sebelum tindakan dibuat, dari histori yang baru ditulis (rumus sama dengan
  // reports.repository problemHours), supaya Peningkatan di Ringkasan masuk akal
  const problemHours = async (key: string, from: Date, to: Date) => {
    const [kind, code] = key.split(':')
    const [row] =
      kind === 'bd'
        ? await sql<{ h: number }[]>`
            SELECT coalesce(sum(EXTRACT(EPOCH FROM (LEAST(resolved_at, ${to}::timestamptz) - GREATEST(reported_at, ${from}::timestamptz)))) / 3600, 0)::float8 AS h
            FROM breakdown WHERE category_code = ${code ?? ''} AND reported_at < ${to} AND resolved_at > ${from}`
        : await sql<{ h: number }[]>`
            SELECT coalesce(sum(EXTRACT(EPOCH FROM (LEAST(ended_at, ${to}::timestamptz) - GREATEST(started_at, ${from}::timestamptz)))) / 3600, 0)::float8 AS h
            FROM unit_state_log WHERE reason_code = ${code ?? ''} AND status IN ('standby', 'delay')
              AND started_at < ${to} AND ended_at > ${from}`
    return Math.round((row?.h ?? 0) * 10) / 10
  }
  for (const a of actions) a.baseline = await problemHours(a.key, day(a.created + 7), day(a.created))
  await sql`INSERT INTO corrective_action ${sql(
    actions.map((a) => ({
      problemKey: a.key,
      problemLabel: a.label,
      title: a.title,
      pic: a.pic,
      dueDate: siteDate(day(a.due)),
      status: a.done == null ? (a.created > 5 ? 'in_progress' : 'open') : 'done',
      baselineHours: a.baseline,
      baselineWindowH: 168,
      createdBy: 'manager',
      createdAt: day(a.created),
      updatedAt: day(a.done ?? a.created),
      doneAt: a.done == null ? null : day(a.done),
    })),
  )}`
  counts.corrective_action = actions.length
  return counts
}

/**
 * Isi HM breakdown (lapor, selesai, detik mesin) dan HM isi BBM histori yang masih kosong.
 * HM di waktu x = HM jangkar (HM telemetri pertama unit, kalau belum ada `unit.hm_start`)
 * dikurangi jam mesin `fuel_hourly` dari x sampai jangkar. Cuma kolom NULL sebelum jangkar
 * yang diisi, jadi aman diulang dan tidak menimpa HM dari worker.
 */
export async function backfillHistoryHm(sql: Db): Promise<{ breakdown: number; refuel: number }> {
  const anchor = sql`
    SELECT u.id, coalesce(t.ts, 'infinity') AS t0, coalesce(t.hm, u.hm_start) AS hm0
    FROM unit u
    LEFT JOIN LATERAL (
      SELECT ts, hm FROM telemetry WHERE unit_id = u.id AND hm IS NOT NULL ORDER BY ts LIMIT 1
    ) t ON true`
  const bd = await sql`
    WITH a AS (${anchor}),
    x AS (
      SELECT b.id,
        round(a.hm0 - coalesce((SELECT sum(engine_s) FROM fuel_hourly f
          WHERE f.unit_id = b.unit_id AND f.hour_start >= b.reported_at AND f.hour_start < a.t0), 0) / 3600.0, 1) AS hm_rep,
        CASE WHEN b.resolved_at < a.t0 THEN round(a.hm0 - coalesce((SELECT sum(engine_s) FROM fuel_hourly f
          WHERE f.unit_id = b.unit_id AND f.hour_start >= b.resolved_at AND f.hour_start < a.t0), 0) / 3600.0, 1) END AS hm_res,
        CASE WHEN b.resolved_at IS NOT NULL THEN (SELECT coalesce(sum(engine_s), 0) FROM fuel_hourly f
          WHERE f.unit_id = b.unit_id AND f.hour_start >= b.reported_at AND f.hour_start < b.resolved_at) END AS eng
      FROM breakdown b JOIN a ON a.id = b.unit_id
      WHERE b.reported_at < a.t0
        AND (b.hm_at_report IS NULL OR (b.hm_at_resolve IS NULL AND b.resolved_at < a.t0)
             OR (b.engine_seconds IS NULL AND b.resolved_at IS NOT NULL))
    )
    UPDATE breakdown b SET
      hm_at_report = coalesce(b.hm_at_report, x.hm_rep),
      hm_at_resolve = coalesce(b.hm_at_resolve, x.hm_res),
      engine_seconds = coalesce(b.engine_seconds, x.eng)
    FROM x WHERE x.id = b.id`
  const rf = await sql`
    WITH a AS (${anchor})
    UPDATE refuel_event r SET hm = round(a.hm0 - coalesce((SELECT sum(engine_s) FROM fuel_hourly f
      WHERE f.unit_id = r.unit_id AND f.hour_start >= r.ts AND f.hour_start < a.t0), 0) / 3600.0, 1)
    FROM a WHERE a.id = r.unit_id AND r.hm IS NULL AND r.ts < a.t0`
  return { breakdown: bd.count, refuel: rf.count }
}

type SimCycle = {
  unit_id: string
  loader_unit_id: string | null
  material_code: string
  load_end_at: string
  payload: number
  status: string
}

type UnitForSession = {
  id: string
  class: string
  role?: string | null
  operators: Record<'A' | 'B', string | null>
  devices: { tablet: string | null }
}

/** Sesi `source = 'sim'` histori: login mulai shift + jeda, logout akhir shift, tanpa HM, P2H lolos. */
function buildSimSessions(p: {
  units: readonly UnitForSession[]
  intervals: readonly Interval[]
  cycles: readonly SimCycle[]
  materialUnit: ReadonlyMap<string, string>
  from: number
  cutoff: number
  rng: Rng
}): Record<string, unknown>[] {
  const withTablet = p.units.filter((u) => u.devices.tablet !== null)
  const intervalsBy = new Map<string, Interval[]>()
  for (const i of p.intervals) {
    if (i.end <= i.start) continue
    const list = intervalsBy.get(i.unitId) ?? []
    list.push(i)
    intervalsBy.set(i.unitId, list)
  }
  type C = { at: number; material: string; payload: number }
  const haulBy = new Map<string, C[]>()
  const loadBy = new Map<string, C[]>()
  for (const c of p.cycles) {
    if (c.status !== 'valid') continue
    const x = { at: Date.parse(c.load_end_at), material: c.material_code, payload: Number(c.payload) }
    const h = haulBy.get(c.unit_id) ?? []
    h.push(x)
    haulBy.set(c.unit_id, h)
    if (c.loader_unit_id) {
      const l = loadBy.get(c.loader_unit_id) ?? []
      l.push(x)
      loadBy.set(c.loader_unit_id, l)
    }
  }
  const out: Record<string, unknown>[] = []
  for (let s = p.from; s < p.cutoff; ) {
    const sh = shiftAtIn(INITIAL_SCHEDULE, new Date(s))
    const start = sh.start.getTime()
    const logout = sh.end.getTime()
    const crew = sh.code === 'DS' ? 'A' : 'B'
    for (const u of withTablet) {
      const op = u.operators[crew]
      // jeda selalu diambil (juga untuk unit tanpa operator) supaya urutan RNG tetap
      const login = start + simLoginDelayMs(p.rng.next(), p.rng.next())
      if (!op) continue
      const kind = unitKindOf(u.role ?? null, u.class)
      const loginAt = new Date(login)
      out.push({
        unit_id: u.id,
        operator_id: op,
        shift_date: sh.shiftDate,
        shift_code: sh.code,
        login_at: loginAt.toISOString(),
        logout_at: new Date(logout).toISOString(),
        p2h: simP2h(loginAt),
        summary: summarizeSession({
          kind,
          login,
          logout,
          intervals: intervalsBy.get(u.id) ?? [],
          cycles: kind === 'support' ? [] : ((kind === 'hauler' ? haulBy : loadBy).get(u.id) ?? []),
          materialUnit: p.materialUnit,
          hmStart: null,
          hmEnd: null,
        }),
      })
    }
    s = sh.end.getTime()
  }
  return out
}

/**
 * Ringkasan sesi histori dari array di memori, aturan sama dengan `sessionSummary` (dijaga history.test.ts):
 * detik per status yang beririsan [login, logout), ritase + produksi per material untuk hauler/loader.
 * `cycles` = ritase unit itu (hauler) atau yang dimuatnya (loader), `at` = load_end_at.
 */
export function summarizeSession(p: {
  kind: ReturnType<typeof unitKindOf>
  login: number
  logout: number
  intervals: readonly { status: string; start: number; end: number }[]
  cycles: readonly { at: number; material: string; payload: number }[]
  materialUnit: ReadonlyMap<string, string>
  hmStart: number | null
  hmEnd: number | null
}) {
  const statusMs = new Map<string, number>()
  for (const i of p.intervals) {
    const ov = Math.min(i.end, p.logout) - Math.max(i.start, p.login)
    if (ov > 0) statusMs.set(i.status, (statusMs.get(i.status) ?? 0) + ov)
  }
  const statusSeconds: Record<string, number> = {}
  for (const [st, ms] of statusMs) statusSeconds[st] = Math.round(ms / 1000)
  let cyclesN: number | null = null
  let production: { material: string; qty: number; unit: string }[] | null = null
  if (p.kind !== 'support') {
    const own = p.cycles.filter((c) => c.at >= p.login && c.at < p.logout)
    cyclesN = own.length
    const byMat = new Map<string, number>()
    for (const c of own) byMat.set(c.material, (byMat.get(c.material) ?? 0) + c.payload)
    production = [...byMat.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([material, qty]) => ({
        material,
        qty: Math.round(qty * 100) / 100,
        unit: p.materialUnit.get(material) ?? '',
      }))
  }
  return {
    workSeconds: Math.round((p.logout - p.login) / 1000),
    statusSeconds,
    cycles: cyclesN,
    production,
    unitKind: p.kind,
    hmStart: p.hmStart,
    hmEnd: p.hmEnd,
  }
}
