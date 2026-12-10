/**
 * Histori asli profil yang punya data impor (wbn: `production.json`, `hour-meter.json`, `fuel.json`, lihat
 * data/profiles/wbn/README.md) menggantikan generator statistik history.ts. Tanggal asli, tanpa geser.
 * Semua `source` backfill/import. Jam dalam shift dikarang (data cuma total jam per shift), deterministik.
 * Pemetaan dan alasannya: ./import-map.ts dan docs/05-data-model.md bagian 4.
 */
import { existsSync } from 'node:fs'
import { INITIAL_SCHEDULE, ishomaWindowFor, plusDays, type ShiftInfo, shiftByDateIn } from '@fms/domain'
import { isLoader, type ShiftCode } from '@fms/shared'
import { loadSiteConfig, profilePath, readJsonFile, resolveRepoPath } from '@fms/shared/config'
import { type FleetMaster, masterFiles, siteFiles } from '@fms/shared/master'
import type { Db } from '../client'
import { simP2h, unitKindOf } from '../repo/sessions'
import { type HistoryCounts, Rng, summarizeSession } from './history'
import {
  classifyBreakdown,
  cyclePhases,
  H,
  layoutShift,
  MIN,
  refuelSource,
  type Seg,
  SHIFT_MS,
  splitPayload,
  spreadTrips,
  standbyCode,
} from './import-map'

type ProdRow = {
  date: string
  shift: ShiftCode
  loader: string
  hauler: string
  category: string
  pit: string
  block_id: string
  material: string
  remarks: string | null
  dump: string
  trips: number
  /** trip x payload nominal (35 t), angka produksi yang dipakai */
  ton: number
  ton_wbn: number
  ton_raw: number
  bcm: number
  status_block: string | null
  blasting: boolean
  ng: string | null
}
type HmRow = {
  date: string
  shift: ShiftCode
  unit: string
  operators: string[]
  hm_start: number | null
  hm_end: number | null
  wh: number
  breakdown_h: number
  standby_h: number
  breakdown_reason: string | null
  standby_reason: string | null
}
type FuelRow = {
  date: string
  shift: ShiftCode
  unit: string
  hm: number | null
  liters: number
  location: string | null
}
type NameMap = {
  loading: { by_pit: Record<string, string>; by_loader: Record<string, string> }
  dump: Record<string, string>
}

/** Profil aktif punya data impor (production.json ada di folder profilnya sendiri). */
export function hasImportedHistory(): boolean {
  const p = profilePath('master', 'production.json')
  return p.includes('/profiles/') && existsSync(resolveRepoPath(p))
}

const rows = <T>(name: string) => readJsonFile<{ rows: T[] }>(profilePath('master', name)).rows

/** Satu unit x shift dari HM (baris ganda per shift digabung). */
type UnitShift = {
  unit: string
  key: string
  sh: ShiftInfo
  ops: string[]
  hmStart: number | null
  hmEnd: number | null
  wh: number
  bd: number
  sb: number
  bdReason: string | null
  sbReason: string | null
  segs: Seg[]
}

export async function seedImportedHistory(sql: Db, opts: { seed: number }): Promise<HistoryCounts> {
  const rng = new Rng(opts.seed * 7919 + 211)
  const cfg = loadSiteConfig()
  const units = new Map(masterFiles.units().map((u) => [u.id, u]))
  const models = new Map(masterFiles.equipmentModels().map((m) => [m.id, m]))
  const opIds = new Set(masterFiles.operators().operators.map((o) => o.id))
  const fleets = masterFiles.fleets()
  // fleet dikunci front: baris produksi klien (per excavator) dipetakan ke fleet lewat area front excavator itu
  const fleetByFront = new Map<string, FleetMaster>()
  for (const f of fleets)
    if (!fleetByFront.has(f.load_geofence) || f.active) fleetByFront.set(f.load_geofence, f)
  const geofenceIds = new Set(
    (siteFiles.geofences().features as { properties: { id: string } }[]).map((f) => f.properties.id),
  )
  const nameMap = readJsonFile<NameMap>(profilePath('site', 'name-map.json'))
  const fleetOfLoader = (loader: string) => {
    const front = nameMap.loading.by_loader[loader]
    return front ? fleetByFront.get(front) : undefined
  }
  const profile = masterFiles.commodityProfiles()[cfg.commodity_profile]
  const materialUnit = new Map((profile?.materials ?? []).map((m) => [m.code, m.unit as string]))

  // ------------------------------------------------------------------ shift
  const shiftCache = new Map<string, { sh: ShiftInfo; ishOff: number | null }>()
  const shiftOf = (date: string, code: ShiftCode) => {
    const k = `${date}|${code}`
    let x = shiftCache.get(k)
    if (!x) {
      const sh = shiftByDateIn(INITIAL_SCHEDULE, date, code)
      const ish = ishomaWindowFor(INITIAL_SCHEDULE, sh, 60)
      x = { sh, ishOff: ish ? ish.start.getTime() - sh.start.getTime() : null }
      shiftCache.set(k, x)
    }
    return x
  }
  const prevKey = (date: string, code: ShiftCode) =>
    code === 'DS' ? `${plusDays(date, -1)}|NS` : `${date}|DS`
  const nextKey = (date: string, code: ShiftCode) =>
    code === 'DS' ? `${date}|NS` : `${plusDays(date, 1)}|DS`

  // ------------------------------------------------------------- HM -> status
  const us = new Map<string, UnitShift>()
  for (const r of rows<HmRow>('hour-meter.json')) {
    if (!units.has(r.unit)) continue
    const key = `${r.unit}|${r.date}|${r.shift}`
    const x = us.get(key)
    const ops = r.operators.filter((o) => opIds.has(o))
    if (x) {
      x.wh += r.wh
      x.bd += r.breakdown_h
      x.sb += r.standby_h
      x.hmStart = minN(x.hmStart, r.hm_start)
      x.hmEnd = maxN(x.hmEnd, r.hm_end)
      for (const o of ops) if (!x.ops.includes(o)) x.ops.push(o)
      x.bdReason ??= r.breakdown_reason
      x.sbReason ??= r.standby_reason
      continue
    }
    us.set(key, {
      unit: r.unit,
      key,
      sh: shiftOf(r.date, r.shift).sh,
      ops,
      hmStart: r.hm_start,
      hmEnd: r.hm_end,
      wh: r.wh,
      bd: r.breakdown_h,
      sb: Math.max(0, r.standby_h),
      bdReason: r.breakdown_reason,
      sbReason: r.standby_reason,
      segs: [],
    })
  }
  const hasBd = (unit: string, dateShift: string) => (us.get(`${unit}|${dateShift}`)?.bd ?? 0) > 0
  const list = [...us.values()].sort((a, b) =>
    a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : a.sh.start.getTime() - b.sh.start.getTime(),
  )
  for (const x of list) {
    const { shiftDate: date, code } = x.sh
    const bdAt = hasBd(x.unit, prevKey(date, code))
      ? 'start'
      : hasBd(x.unit, nextKey(date, code))
        ? 'end'
        : 'mid'
    x.segs = layoutShift({
      start: x.sh.start.getTime(),
      whH: x.wh,
      bdH: x.bd,
      sbH: x.sb,
      standbyCode: standbyCode(x.sbReason),
      bdAt,
      ishomaOffsetMs: shiftOf(date, code).ishOff,
      midFrac: rng.range(0.25, 0.75),
    })
  }
  /** HM saat `t`: HM awal + jam operasi sebelum `t` (HM nikel = jam kerja), dibatasi HM akhir. */
  const hmAt = (x: UnitShift, t: number) => {
    if (x.hmStart == null) return null
    let ms = 0
    for (const s of x.segs) if (s.status === 'operating') ms += Math.max(0, Math.min(s.end, t) - s.start)
    const v = x.hmStart + ms / H
    return Math.round((x.hmEnd != null ? Math.min(v, x.hmEnd) : v) * 10) / 10
  }
  const opAt = (x: UnitShift, t: number) => {
    if (x.ops.length === 0) return null
    const i = Math.floor((t - x.sh.start.getTime()) / (SHIFT_MS / x.ops.length))
    return x.ops[Math.min(x.ops.length - 1, Math.max(0, i))] ?? null
  }

  // ------------------------------------------- breakdown (blok bersambung digabung)
  type Block = { x0: UnitShift; x1: UnitShift; segs: Seg[]; texts: string[] }
  const blocks: Block[] = []
  let cur: Block | null = null
  for (const x of list) {
    for (const s of x.segs) {
      if (s.status !== 'breakdown') continue
      if (cur && cur.x0.unit === x.unit && (cur.segs.at(-1) as Seg).end === s.start) {
        cur.segs.push(s)
        cur.x1 = x
      } else {
        cur = { x0: x, x1: x, segs: [s], texts: [] }
        blocks.push(cur)
      }
      if (x.bdReason?.trim()) cur.texts.push(x.bdReason.trim())
    }
  }
  const breakdowns: Record<string, unknown>[] = []
  let maintenance = 0
  for (const b of blocks) {
    const text = b.texts.at(-1) ?? null // teks terakhir paling lengkap (baris DONE bertambah)
    const c = classifyBreakdown(text)
    const start = (b.segs[0] as Seg).start
    const end = (b.segs.at(-1) as Seg).end
    if (c.kind === 'maintenance') {
      for (const s of b.segs) {
        s.status = 'maintenance'
        s.reason = 'M01'
      }
      maintenance++
      continue
    }
    breakdowns.push({
      unit_id: b.x0.unit,
      operator_id: opAt(b.x0, start),
      category_code: c.category,
      description: text,
      reported_at: new Date(start).toISOString(),
      resolved_at: new Date(end).toISOString(),
      hm_at_report: hmAt(b.x0, start),
      hm_at_resolve: hmAt(b.x1, end),
      engine_seconds: 0,
    })
  }

  // ------------------------------------------------------------- unit_state_log
  type Interval = {
    unitId: string
    status: string
    start: number
    end: number
    reason: string | null
    op: string | null
    sh: ShiftInfo
  }
  const intervals: Interval[] = []
  const activityOf = (unitId: string, status: string) => {
    if (status === 'standby') return 'parked'
    if (status !== 'operating') return null
    const cls = units.get(unitId)?.class ?? ''
    return isLoader(cls) ? 'loading' : cls === 'dozer' ? 'working' : 'travel'
  }
  for (const x of list) {
    const span = SHIFT_MS / Math.max(1, x.ops.length)
    const cuts = x.ops.map((_, i) => x.sh.start.getTime() + i * span).slice(1)
    for (const s of x.segs) {
      let a = s.start
      for (const c of [...cuts.filter((c) => c > s.start && c < s.end), s.end]) {
        intervals.push({
          unitId: x.unit,
          status: s.status,
          start: a,
          end: c,
          reason: s.reason,
          op: opAt(x, a),
          sh: x.sh,
        })
        a = c
      }
    }
  }

  // ------------------------------------------------------------------- cycle
  const nominalOf = (f: FleetMaster | undefined) => {
    const c = f?.calibration ?? avgCal
    return {
      load: c.load_min * MIN,
      haul: c.haul_loaded_min * MIN,
      dump: c.dump_min * MIN,
      ret: c.return_empty_min * MIN,
    }
  }
  const avgCal = (() => {
    const cs = fleets.map((f) => f.calibration)
    const avg = (k: 'load_min' | 'haul_loaded_min' | 'dump_min' | 'return_empty_min' | 'haul_km') =>
      cs.reduce((a, c) => a + c[k], 0) / Math.max(1, cs.length)
    return {
      load_min: avg('load_min'),
      haul_loaded_min: avg('haul_loaded_min'),
      dump_min: avg('dump_min'),
      return_empty_min: avg('return_empty_min'),
      haul_km: avg('haul_km'),
    }
  })()
  const maxCycleMs = cfg.rules.ritase.max_cycle_min * MIN
  const groups = new Map<string, ProdRow[]>()
  for (const r of rows<ProdRow>('production.json')) {
    const k = `${r.hauler}|${r.date}|${r.shift}`
    const g = groups.get(k)
    if (g) g.push(r)
    else groups.set(k, [r])
  }
  const cycles: Record<string, unknown>[] = []
  let fallbackWindows = 0
  for (const [k, g] of groups) {
    const first = g[0] as ProdRow
    const x = us.get(k)
    const n = g.reduce((a, r) => a + r.trips, 0)
    const opBlocks = (segs: Seg[]) =>
      segs.filter((s) => s.status === 'operating').map((s) => [s.start, s.end] as [number, number])
    let blocks = x ? opBlocks(x.segs) : []
    const opMs = blocks.reduce((a, [s, e]) => a + e - s, 0)
    if (opMs < n * 8 * MIN) {
      // HM tidak ada / jam kerja terlalu sedikit untuk ritasenya: jam kerja standar shift
      fallbackWindows++
      const { sh, ishOff } = shiftOf(first.date, first.shift)
      blocks = opBlocks(
        layoutShift({
          start: sh.start.getTime(),
          whH: 10.5,
          bdH: 0,
          sbH: 1.5,
          standbyCode: null,
          bdAt: 'mid',
          ishomaOffsetMs: ishOff,
          midFrac: 0.5,
        }),
      )
    }
    const slots = spreadTrips(blocks, n)
    let si = 0
    for (const r of g) {
      const fleet = fleetOfLoader(r.loader)
      const nominal = nominalOf(fleet)
      const haulM = Math.round((fleet?.calibration.haul_km ?? avgCal.haul_km) * 1000)
      const qtys = splitPayload(materialUnit.get(r.material) === 'BCM' ? r.bcm : r.ton, r.trips)
      const lgf = nameMap.loading.by_loader[r.loader] ?? nameMap.loading.by_pit[r.pit] ?? null
      const dgf = nameMap.dump[r.dump] ?? null
      for (let i = 0; i < r.trips; i++) {
        const [s, e] = slots[si++] as [number, number]
        const ph = cyclePhases(e - s, nominal, maxCycleMs, () => rng.normal(1, 0.06))
        const tq = Math.round(s / 1000) * 1000
        const tl = tq + ph.queueLoad
        const tle = tl + ph.load
        const tda = tle + ph.haul
        const tds = tda + ph.queueDump
        const tde = tds + ph.dump
        const tce = tde + ph.ret
        const iso = (t: number) => new Date(Math.round(t / 1000) * 1000).toISOString()
        const sec = (ms: number) => Math.round(ms / 1000)
        cycles.push({
          unit_id: r.hauler,
          operator_id: x ? opAt(x, tq) : null,
          loader_unit_id: units.has(r.loader) ? r.loader : null,
          fleet_id: fleet?.id ?? null,
          material_code: r.material,
          load_geofence_id: lgf && geofenceIds.has(lgf) ? lgf : null,
          dump_geofence_id: dgf && geofenceIds.has(dgf) ? dgf : null,
          shift_date: r.date,
          shift_code: r.shift,
          queue_load_at: iso(tq),
          load_start_at: iso(tl),
          load_end_at: iso(tle),
          dump_arrive_at: iso(tda),
          dump_start_at: iso(tds),
          dump_end_at: iso(tde),
          cycle_end_at: iso(tce),
          queue_load_s: sec(ph.queueLoad),
          load_s: sec(ph.load),
          haul_s: sec(ph.haul),
          queue_dump_s: sec(ph.queueDump),
          dump_s: sec(ph.dump),
          return_s: sec(ph.ret),
          total_s: sec(tce - tq),
          payload: qtys[i],
          payload_source: 'nominal',
          distance_loaded_m: haulM,
          distance_empty_m: haulM,
          fuel_l: null,
          status: 'valid',
          suspect_reason: null,
          source: 'backfill',
          meta: {
            block: r.block_id,
            category: r.category,
            remarks: r.remarks,
            ton_raw: r.ton_raw,
            ton_wbn: r.ton_wbn,
            pit: r.pit,
            dump_raw: r.dump,
            status_block: r.status_block,
            blasting: r.blasting,
            ng: r.ng,
          },
        })
      }
    }
  }

  // ------------------------------------------------------- refuel + fuel_hourly
  const fuel = rows<FuelRow>('fuel.json').filter((r) => units.has(r.unit))
  const refuelGroups = new Map<string, FuelRow[]>()
  for (const r of fuel) {
    const k = `${r.unit}|${r.date}|${r.shift}`
    const g = refuelGroups.get(k)
    if (g) g.push(r)
    else refuelGroups.set(k, [r])
  }
  const refuels: Record<string, unknown>[] = []
  for (const g of refuelGroups.values()) {
    const { sh } = shiftOf((g[0] as FuelRow).date, (g[0] as FuelRow).shift)
    g.forEach((r, i) => {
      // tersebar dalam shift, menit bulat; tidak ada jam asli di data
      const t = sh.start.getTime() + ((i + 1) / (g.length + 1)) * SHIFT_MS + rng.range(-45, 45) * MIN
      refuels.push({
        unit_id: r.unit,
        ts: new Date(Math.round(t / MIN) * MIN).toISOString(),
        liters: r.liters,
        source: refuelSource(r.location),
        hm: r.hm,
        location_name: r.location,
      })
    })
  }
  // BBM per jam: liter isi unit itu / jam kerja HM (rata per unit), dibatasi 0,25 sampai 4x standar model;
  // tanpa catatan isi BBM = standar model. Jadi grafik dan rasio BBM tidak kosong (tidak ada flow meter).
  const litersBy = new Map<string, number>()
  for (const r of fuel) litersBy.set(r.unit, (litersBy.get(r.unit) ?? 0) + r.liters)
  const whBy = new Map<string, number>()
  for (const x of list) whBy.set(x.unit, (whBy.get(x.unit) ?? 0) + x.wh)
  const lphOf = new Map<string, number>()
  for (const [id, u] of units) {
    const std = models.get(u.model_id)?.fuel?.working_lph ?? null
    const l = litersBy.get(id) ?? 0
    const wh = whBy.get(id) ?? 0
    const real = l > 0 && wh > 0 ? l / wh : null
    const lph = real != null && std != null ? Math.min(std * 4, Math.max(std * 0.25, real)) : (real ?? std)
    if (lph) lphOf.set(id, lph)
  }
  const fuelH = new Map<string, { used: number; engine: number }>()
  for (const i of intervals) {
    const lph = lphOf.get(i.unitId)
    if (i.status !== 'operating' || !lph) continue
    for (let t = i.start; t < i.end; ) {
      const hour = Math.floor(t / H) * H
      const seg = Math.min(i.end, hour + H) - t
      const k = `${i.unitId}|${hour}`
      const f = fuelH.get(k) ?? { used: 0, engine: 0 }
      f.used += (lph * seg) / H
      f.engine += seg / 1000
      fuelH.set(k, f)
      t += seg
    }
  }
  const fuelRows = [...fuelH.entries()].map(([k, f]) => {
    const [unitId, hour] = k.split('|')
    const ret = models.get(units.get(unitId ?? '')?.model_id ?? '')?.fuel?.return_ratio ?? 0.5
    const inL = f.used / (1 - ret)
    return {
      unit_id: unitId,
      hour_start: new Date(Number(hour)).toISOString(),
      fuel_in_l: round2(inL),
      fuel_out_l: round2(inL - f.used),
      fuel_used_l: round2(f.used),
      engine_s: Math.round(f.engine),
      idle_s: 0,
      idle_fuel_l: 0,
      working_s: Math.round(f.engine),
      distance_m: 0,
    }
  })

  // ---------------------------------------------------------- operator_session
  type C = { at: number; material: string; payload: number }
  const haulBy = new Map<string, C[]>()
  const loadBy = new Map<string, C[]>()
  for (const c of cycles) {
    const v = {
      at: Date.parse(c.load_end_at as string),
      material: c.material_code as string,
      payload: c.payload as number,
    }
    push(haulBy, c.unit_id as string, v)
    if (c.loader_unit_id) push(loadBy, c.loader_unit_id as string, v)
  }
  const intervalsBy = new Map<string, Interval[]>()
  for (const i of intervals) push(intervalsBy, i.unitId, i)
  const sessions: Record<string, unknown>[] = []
  for (const x of list) {
    if (x.ops.length === 0) continue
    const u = units.get(x.unit)
    const kind = unitKindOf(u?.role ?? null, u?.class ?? '')
    const span = SHIFT_MS / x.ops.length
    x.ops.forEach((op, i) => {
      const first = i === 0
      const last = i === x.ops.length - 1
      const login = x.sh.start.getTime() + i * span + (first ? Math.round(rng.range(3, 12)) * MIN : 0)
      const logout = x.sh.start.getTime() + (i + 1) * span
      const hmLogin = first ? x.hmStart : hmAt(x, login)
      const hmLogout = last ? x.hmEnd : hmAt(x, logout)
      sessions.push({
        unit_id: x.unit,
        operator_id: op,
        shift_date: x.sh.shiftDate,
        shift_code: x.sh.code,
        login_at: new Date(login).toISOString(),
        logout_at: new Date(logout).toISOString(),
        hm_login: hmLogin,
        hm_logout: hmLogout,
        p2h: { ...simP2h(new Date(login)), source: 'import' },
        summary: summarizeSession({
          kind,
          login,
          logout,
          intervals: intervalsBy.get(x.unit) ?? [],
          cycles: kind === 'support' ? [] : ((kind === 'hauler' ? haulBy : loadBy).get(x.unit) ?? []),
          materialUnit,
          hmStart: hmLogin,
          hmEnd: hmLogout,
        }),
      })
    })
  }

  // -------------------------------------------------------------------- tulis
  const counts: HistoryCounts = {}
  const bulk = async (name: string, data: unknown[], size: number, q: string) => {
    for (let i = 0; i < data.length; i += size) await sql.unsafe(q, [data.slice(i, i + size)] as never)
    counts[name] = data.length
  }
  await bulk(
    'operator_session',
    sessions,
    3000,
    `INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout,
       p2h, end_reason, summary, source)
     SELECT unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout, p2h, 'shift_end', summary, 'import'
     FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, shift_date date, shift_code text,
       login_at timestamptz, logout_at timestamptz, hm_login numeric, hm_logout numeric, p2h jsonb, summary jsonb)`,
  )
  await bulk(
    'unit_state_log',
    intervals.map((i) => ({
      unit_id: i.unitId,
      status: i.status,
      activity: activityOf(i.unitId, i.status),
      reason_code: i.reason,
      started_at: new Date(i.start).toISOString(),
      ended_at: new Date(i.end).toISOString(),
      operator_id: i.op,
      shift_date: i.sh.shiftDate,
      shift_code: i.sh.code,
    })),
    5000,
    `INSERT INTO unit_state_log (unit_id, status, activity, reason_code, started_at, ended_at, source, operator_id, shift_date, shift_code)
     SELECT unit_id, status, activity, reason_code, started_at, ended_at, 'backfill', operator_id, shift_date, shift_code
     FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, status text, activity text, reason_code text, started_at timestamptz,
       ended_at timestamptz, operator_id text, shift_date date, shift_code text)`,
  )
  await bulk(
    'cycle',
    cycles,
    4000,
    `INSERT INTO cycle (unit_id, operator_id, loader_unit_id, fleet_id, material_code, load_geofence_id, dump_geofence_id,
       shift_date, shift_code, queue_load_at, load_start_at, load_end_at, dump_arrive_at, dump_start_at, dump_end_at, cycle_end_at,
       queue_load_s, load_s, haul_s, queue_dump_s, dump_s, return_s, total_s, payload, payload_source, distance_loaded_m,
       distance_empty_m, fuel_l, status, suspect_reason, source, meta)
     SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, loader_unit_id text, fleet_id text,
       material_code text, load_geofence_id text, dump_geofence_id text, shift_date date, shift_code text, queue_load_at timestamptz,
       load_start_at timestamptz, load_end_at timestamptz, dump_arrive_at timestamptz, dump_start_at timestamptz,
       dump_end_at timestamptz, cycle_end_at timestamptz, queue_load_s int, load_s int, haul_s int, queue_dump_s int, dump_s int,
       return_s int, total_s int, payload numeric, payload_source text, distance_loaded_m int, distance_empty_m int,
       fuel_l numeric, status text, suspect_reason text, source text, meta jsonb)`,
  )
  await bulk(
    'fuel_hourly',
    fuelRows,
    5000,
    `INSERT INTO fuel_hourly SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, hour_start timestamptz,
       fuel_in_l numeric, fuel_out_l numeric, fuel_used_l numeric, engine_s int, idle_s int, idle_fuel_l numeric, working_s int, distance_m int)`,
  )
  // tanpa flow meter: konsumsi sejak isi sebelumnya dan selisihnya tidak diketahui (null, seperti worker)
  await bulk(
    'refuel_event',
    refuels,
    5000,
    `INSERT INTO refuel_event (unit_id, ts, liters, source, hm, location_name)
     SELECT unit_id, ts, liters, source, hm, location_name FROM jsonb_to_recordset($1::jsonb)
     AS x(unit_id text, ts timestamptz, liters numeric, source text, hm numeric, location_name text)`,
  )
  await bulk(
    'breakdown',
    breakdowns,
    5000,
    `INSERT INTO breakdown (unit_id, operator_id, category_code, description, source, status, reported_at, resolved_at,
       hm_at_report, hm_at_resolve, engine_seconds)
     SELECT unit_id, operator_id, category_code, description, 'backfill', 'resolved', reported_at, resolved_at,
       hm_at_report, hm_at_resolve, engine_seconds
     FROM jsonb_to_recordset($1::jsonb) AS x(unit_id text, operator_id text, category_code text, description text,
       reported_at timestamptz, resolved_at timestamptz, hm_at_report numeric, hm_at_resolve numeric, engine_seconds int)`,
  )
  counts.maintenance_block = maintenance
  counts.cycle_default_window = fallbackWindows

  // target per shift untuk semua tanggal histori (master cuma mengisi 30 hari terakhir dari hari ini)
  const dates = [...new Set(list.map((x) => x.sh.shiftDate))].sort()
  const targets = dates.flatMap((d) =>
    cfg.shifts.flatMap((s) =>
      Object.entries(cfg.targets.per_shift)
        .filter(([m]) => materialUnit.has(m))
        .map(([m, target]) => ({ shiftDate: d, shiftCode: s.code, materialCode: m, target })),
    ),
  )
  if (targets.length > 0) await sql`INSERT INTO shift_target ${sql(targets)} ON CONFLICT DO NOTHING`
  // assignment fleet awal ikut mundur ke awal histori (BBM per fleet membaca fleet_assignment)
  const first = dates[0]
  if (first) {
    await sql`UPDATE fleet_assignment SET started_at = ${shiftByDateIn(INITIAL_SCHEDULE, first, 'DS').start}
              WHERE reason = 'Seed awal' AND started_at > ${shiftByDateIn(INITIAL_SCHEDULE, first, 'DS').start}`
  }
  return counts
}

function push<T>(m: Map<string, T[]>, k: string, v: T) {
  const a = m.get(k)
  if (a) a.push(v)
  else m.set(k, [v])
}
function round2(n: number) {
  return Math.round(n * 100) / 100
}
function minN(a: number | null, b: number | null) {
  return a == null ? b : b == null ? a : Math.min(a, b)
}
function maxN(a: number | null, b: number | null) {
  return a == null ? b : b == null ? a : Math.max(a, b)
}
