/**
 * Seed master data + peta dari folder `data/`. Lihat docs/05-data-model.md bagian 2.
 * Dipanggil di dalam satu transaksi oleh run.ts.
 */
import { shiftAt, siteDate } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { masterFiles, siteFiles } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import type { Db } from '../client'
import { rebuildRouteGeom } from '../repo/fleets'
import { insertMissingHaulPlans } from '../repo/haul-plan'
import { insertInitialShiftSchedule } from '../repo/shift-schedule'
import { upsertDestinationBox } from '../repo/site-geo'
import { geomFromGeoJson } from '../sql-helpers'
import { seedRoles } from './access'
import { materialRowsFromProfile, payloadRowsFromModels } from './material-rows'
import { p2hSeedRows } from './p2h-rows'
import { selectSeedUsers } from './user'

type GeoFeature = {
  geometry: { type: string; coordinates: unknown }
  properties: Record<string, unknown>
}

function omit<T extends Record<string, unknown>>(obj: T, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)))
}

const hashCache = new Map<string, string>()
async function hashOnce(plain: string): Promise<string> {
  let h = hashCache.get(plain)
  if (!h) {
    h = await bcrypt.hash(plain, 10)
    hashCache.set(plain, h)
  }
  return h
}

/** Semua tabel (anak dulu) untuk dikosongkan sebelum seed ulang. */
export const ALL_TABLES = [
  'p2h_item',
  'p2h_template',
  'corrective_action',
  'site_setting',
  'audit_log',
  'weather_log',
  'shift_target',
  'haul_plan',
  'dispatch_order',
  'dispatch_suggestion',
  'message',
  'conversation',
  'alert_activity',
  'alert',
  'breakdown',
  'overspeed_event',
  'refuel_event',
  'fuel_hourly',
  'cycle',
  'geofence_event',
  'telemetry',
  'unit_state_daily',
  'trail_hourly',
  'unit_state_log',
  'operator_session',
  'fleet_assignment',
  'fleet',
  'camera',
  'route',
  'geofence',
  'road_point',
  'km_marker',
  'road_segment',
  'road_node',
  'breakdown_category',
  'delay_code',
  'quick_message',
  'unit_roster',
  'operator',
  'unit',
  'model_payload',
  'equipment_model',
  'material',
  'shift_schedule',
  'app_user',
  'role_access',
  'role',
] as const

export async function truncateAll(sql: Db): Promise<void> {
  await sql.unsafe(`TRUNCATE ${ALL_TABLES.join(', ')} RESTART IDENTITY CASCADE`)
}

export async function seedMaster(sql: Db, opts: { historyDays: number }): Promise<Record<string, number>> {
  const cfg = loadSiteConfig()
  const counts: Record<string, number> = {}

  // --- role + role_access (sebelum app_user: app_user.role FK ke role)
  const users = masterFiles.users()
  Object.assign(counts, await seedRoles(sql, users))

  // --- jadwal shift: versi awal saja (DS 06:00, NS 18:00); histori seed dihitung dengan versi ini
  await insertInitialShiftSchedule(sql)
  counts.shift_schedule = 1

  // --- app_user (akun dengan password_env cuma dibuat kalau env-nya terisi)
  const pw = await hashOnce(users.password_demo)
  const picked = selectSeedUsers(users.users, process.env)
  for (const s of picked.skipped) {
    console.info(
      `Akun ${s.username} dilewati: ${s.reason}. Isi lalu make seed lagi, atau pakai make user-add.`,
    )
  }
  const userRows = []
  for (const { user: u, password } of picked.create) {
    userRows.push({
      id: u.username,
      fullName: u.name,
      role: u.role,
      title: u.title,
      // password sendiri di-hash terpisah, tidak masuk cache password demo
      passwordHash: password === null ? pw : await bcrypt.hash(password, 10),
    })
  }
  await sql`INSERT INTO app_user ${sql(userRows)}`
  counts.app_user = userRows.length

  // --- material (profil aktif)
  const profile = masterFiles.commodityProfiles()[cfg.commodity_profile]
  if (!profile)
    throw new Error(`Profil komoditas "${cfg.commodity_profile}" tidak ada di commodity-profiles.json`)
  const materials = materialRowsFromProfile(profile)
  await sql`INSERT INTO material ${sql(materials)}`
  counts.material = materials.length

  // --- equipment_model
  const models = masterFiles.equipmentModels()
  await sql`INSERT INTO equipment_model ${sql(
    models.map((m) => ({
      id: m.id,
      class: m.cls,
      brand: m.brand,
      model: m.model,
      icon: m.icon,
      specs: sql.json(m),
    })),
  )}`
  counts.equipment_model = models.length

  // --- model_payload (payload nominal truk per material)
  const payloads = payloadRowsFromModels(
    models,
    materials.map((m) => m.code),
  )
  if (payloads.length > 0) await sql`INSERT INTO model_payload ${sql(payloads)}`
  counts.model_payload = payloads.length

  // --- unit
  const units = masterFiles.units()
  await sql`INSERT INTO unit ${sql(
    units.map((u) => ({
      id: u.id,
      modelId: u.model_id,
      class: u.class,
      year: u.year,
      hmStart: u.hm_start,
      haulGroup: u.haul_group ?? null,
      role: u.role,
      devices: sql.json(u.devices),
    })),
  )}`
  counts.unit = units.length

  // --- operator (+ staff)
  const ops = masterFiles.operators()
  const people = [...ops.operators, ...ops.staff]
  const operatorRows = []
  for (const o of people) {
    operatorRows.push({
      id: o.id,
      fullName: o.name,
      employeeNo: o.employee_no ?? null,
      crew: o.crew,
      role: o.role,
      title: o.title ?? null,
      simper: o.simper ? sql.json(o.simper) : null,
      pinHash: await hashOnce(o.pin_demo ?? '1234'),
      simProfile: o.sim_profile ? sql.json(o.sim_profile) : null,
    })
  }
  await sql`INSERT INTO operator ${sql(operatorRows)}`
  counts.operator = operatorRows.length

  // --- unit_roster
  const roster = units.flatMap((u) => [
    { unitId: u.id, crew: 'A', operatorId: u.operators.A },
    { unitId: u.id, crew: 'B', operatorId: u.operators.B },
  ])
  await sql`INSERT INTO unit_roster ${sql(roster)}`
  counts.unit_roster = roster.length

  // --- delay_code & breakdown_category
  const codes = masterFiles.delayCodes()
  await sql`INSERT INTO delay_code ${sql(codes)}`
  counts.delay_code = codes.length
  const quick = Object.entries(masterFiles.quickMessages()).flatMap(([kind, list]) =>
    list.map((q, i) => ({ code: q.code, kind, text: q.text, sort: i + 1 })),
  )
  await sql`INSERT INTO quick_message ${sql(quick)}`
  counts.quick_message = quick.length
  const cats = masterFiles.breakdownCategories()
  for (const c of cats) {
    await sql`
      INSERT INTO breakdown_category (code, name, icon, mttr_min, can_move, safety_alert)
      VALUES (${c.code}, ${c.name}, ${c.icon}, int4range(${c.mttr_min[0]}, ${c.mttr_min[1]}, '[]'),
              ${c.can_move}, ${c.safety_alert ?? false})`
  }
  counts.breakdown_category = cats.length

  // --- template P2H per kelas unit (aturan kelas tanpa template: lihat p2h-rows.ts)
  const p2h = p2hSeedRows(masterFiles.p2hTemplates())
  await sql`INSERT INTO p2h_template ${sql(
    p2h.templates.map((t) => ({
      ...t,
      notes: sql.json(t.notes),
      dangerCodes: sql.json(t.dangerCodes as never),
    })),
  )}`
  await sql`INSERT INTO p2h_item ${sql(p2h.items)}`
  counts.p2h_template = p2h.templates.length
  counts.p2h_item = p2h.items.length

  // --- road_node
  const nodes = siteFiles.roadNodes().features as GeoFeature[]
  for (const f of nodes) {
    const p = f.properties
    await sql`
      INSERT INTO road_node (id, kind, name, elev_rl, props, geom)
      VALUES (${p.id as string}, ${p.kind as string}, ${p.name as string}, ${(p.elev as number) ?? null},
              ${sql.json(omit(p, ['id', 'kind', 'name', 'elev']) as never)}, ${geomFromGeoJson(sql, f.geometry)})`
  }
  counts.road_node = nodes.length

  // --- road_segment
  const segs = siteFiles.roadNetwork().features as GeoFeature[]
  for (const f of segs) {
    const p = f.properties
    await sql`
      INSERT INTO road_segment (id, road_code, road_name, from_node, to_node, kind, length_m, speed_limit_kmh,
                                width_m, grade_pct, two_way, geom)
      VALUES (${p.id as string}, ${p.road as string}, ${p.road_name as string}, ${p.from_node as string},
              ${p.to_node as string}, ${p.kind as string}, ${p.length_m as number}, ${p.speed_limit_kmh as number},
              ${(p.width_m as number) ?? null}, ${(p.grade_pct as number) ?? null}, ${(p.two_way as boolean) ?? true},
              ${geomFromGeoJson(sql, f.geometry)})`
  }
  counts.road_segment = segs.length

  // --- km_marker
  const kms = siteFiles.kmMarkers().features as GeoFeature[]
  for (const f of kms) {
    const p = f.properties
    await sql`
      INSERT INTO km_marker (id, road_code, km, label, geom)
      VALUES (${p.id as string}, ${p.road as string}, ${p.km as number}, ${p.label as string},
              ${geomFromGeoJson(sql, f.geometry)})`
  }
  counts.km_marker = kms.length

  // --- geofence
  const gfs = siteFiles.geofences().features as GeoFeature[]
  for (const f of gfs) {
    const p = f.properties
    await sql`
      INSERT INTO geofence (id, name, type, speed_limit_kmh, material_code, loader_unit_id, node_id, is_active, props, geom)
      VALUES (${p.id as string}, ${p.name as string}, ${p.type as string}, ${(p.speed_limit_kmh as number) ?? null},
              ${(p.material as string) ?? null}, ${(p.loader_unit_id as string) ?? null}, ${(p.node as string) ?? null},
              ${(p.active as boolean) ?? true},
              ${sql.json(omit(p, ['id', 'name', 'type', 'speed_limit_kmh', 'material', 'loader_unit_id', 'node', 'active']) as never)},
              ST_Multi(${geomFromGeoJson(sql, f.geometry)}))`
  }
  counts.geofence = gfs.length
  // Migration jalan saat tabel masih kosong, jadi kotak destination dibuat di sini (rumus tetap di SQL).
  counts.destination = 0
  for (const f of gfs) {
    const p = f.properties
    if (p.type !== 'loading' && p.type !== 'dumping') continue
    if (await upsertDestinationBox(sql, p.id as string)) counts.destination++
  }

  // --- route (FK fleet deferrable, fleet diisi sesudahnya dalam transaksi yang sama)
  const routes = siteFiles.routes()
  await sql`INSERT INTO route ${sql(
    routes.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      fleetId: r.fleet,
      fromNode: r.from_node,
      toNode: r.to_node,
      nodeIds: r.nodes,
      edges: sql.json(r.edges),
      lengthM: r.length_m,
    })),
  )}`
  const broken = await rebuildRouteGeom(sql)
  if (broken > 0) throw new Error(`${broken} rute gagal dibangun jadi LineString utuh`)
  counts.route = routes.length

  // --- camera
  const cams = siteFiles.cameras().features as GeoFeature[]
  for (const f of cams) {
    const p = f.properties
    await sql`
      INSERT INTO camera (id, name, kind, unit_id, heading_deg, stream_url, snapshot_url, geom)
      VALUES (${p.id as string}, ${p.name as string}, ${p.kind as string}, ${(p.unit_id as string) ?? null},
              ${(p.heading_deg as number) ?? null}, ${(p.stream_url as string) ?? null},
              ${(p.snapshot_url as string) ?? null}, ${geomFromGeoJson(sql, f.geometry)})`
  }
  counts.camera = cams.length

  // --- fleet + fleet_assignment
  const fleets = masterFiles.fleets()
  await sql`INSERT INTO fleet ${sql(
    fleets.map((f) => ({
      id: f.id,
      name: f.name,
      materialCode: f.material,
      loadGeofenceId: f.load_geofence,
      dumpGeofenceId: f.dump_geofence,
      haulGroup: f.haul_group ?? null,
      haulRouteId: f.haul_route,
      returnRouteId: f.return_route,
      isActive: f.active,
      calibration: sql.json(f.calibration),
    })),
  )}`
  counts.fleet = fleets.length

  // Assignment dimulai sebelum periode histori supaya laporan histori punya fleet yang benar.
  const now = new Date()
  const histStart = shiftAt(new Date(now.getTime() - (opts.historyDays + 1) * 86_400_000)).start
  const assignments = units
    .filter((u) => isHauler(u.class))
    .map((u) => ({ unitId: u.id, fleetId: u.fleet_id, startedAt: histStart, reason: 'Seed awal' }))
  await sql`INSERT INTO fleet_assignment ${sql(assignments)}`
  counts.fleet_assignment = assignments.length

  // --- shift_target: periode histori + hari ini + besok
  const targets: { shiftDate: string; shiftCode: string; materialCode: string; target: number }[] = []
  for (let d = -opts.historyDays - 1; d <= 1; d++) {
    const date = siteDate(new Date(now.getTime() + d * 86_400_000))
    for (const s of cfg.shifts) {
      for (const [mat, target] of Object.entries(cfg.targets.per_shift)) {
        if (materials.some((m) => m.code === mat)) {
          targets.push({ shiftDate: date, shiftCode: s.code, materialCode: mat, target })
        }
      }
    }
  }
  await sql`INSERT INTO shift_target ${sql(targets)} ON CONFLICT DO NOTHING`
  counts.shift_target = targets.length

  // --- plan bulanan per kelompok hauling (cuma profil yang punya)
  counts.haul_plan = await insertMissingHaulPlans(sql, masterFiles.haulPlans())

  // --- percakapan per unit yang punya tablet + broadcast
  const conversations = [
    { id: 'broadcast:all', kind: 'broadcast', unitId: null, fleetId: null, title: 'Semua unit' },
    ...fleets.map((f) => ({
      id: `broadcast:${f.id}`,
      kind: 'broadcast',
      unitId: null,
      fleetId: f.id,
      title: f.name,
    })),
    ...units
      .filter((u) => u.devices.tablet)
      .map((u) => ({ id: `unit:${u.id}`, kind: 'unit', unitId: u.id, fleetId: null, title: u.id })),
  ]
  await sql`INSERT INTO conversation ${sql(conversations)}`
  counts.conversation = conversations.length

  return counts
}
