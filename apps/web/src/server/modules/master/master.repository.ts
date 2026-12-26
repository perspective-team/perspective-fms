import 'server-only'
import { type HaulGroup, isLoader } from '@fms/shared'
import type {
  DelayCodeCreateInput,
  DelayCodeUpdateInput,
  OperatorCreateInput,
  OperatorUpdateInput,
  QuickMessageCreateInput,
  QuickMessageUpdateInput,
  UnitCreateInput,
  UnitUpdateInput,
} from '@/lib/master-records'
import { db, type Tx } from '../../db'

export type DelayCodeRow = { code: string; category: 'standby' | 'delay' | 'maintenance'; name: string }

export async function delayCodes(): Promise<DelayCodeRow[]> {
  return db()<DelayCodeRow[]>`SELECT code, category, name FROM delay_code ORDER BY code`
}

/** Daftar operator tanpa data sensitif (sim_profile & PIN tidak pernah keluar). */
export async function operators() {
  return db()<
    {
      id: string
      name: string
      crew: string
      role: string
      title: string | null
      photoUpdatedAt: Date | null
    }[]
  >`
    SELECT id, full_name AS name, crew, role, title, photo_updated_at
    FROM operator WHERE is_active ORDER BY id`
}

export async function unitsDetail() {
  return db()<
    {
      id: string
      cls: string
      modelId: string
      year: number | null
      hmStart: number
      haulGroup: HaulGroup | null
      devices: Record<string, string | null>
      fleetId: string | null
      isActive: boolean
      updatedAt: Date
    }[]
  >`
    SELECT u.id, u.class AS cls, u.model_id, u.year, u.hm_start, u.haul_group, u.devices, fa.fleet_id, u.is_active, u.updated_at
    FROM unit u LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL ORDER BY u.id`
}

/** Termasuk operator nonaktif (Master Data bisa mengaktifkan lagi). Tanpa sim_profile & PIN. */
export async function operatorsDetail() {
  return db()<
    {
      id: string
      name: string
      employeeNo: string | null
      crew: string
      role: string
      title: string | null
      simper: { number: string; permits: string[]; expiry: string } | null
      isActive: boolean
      updatedAt: Date
    }[]
  >`
    SELECT id, full_name AS name, employee_no, crew, role, title, simper, is_active, updated_at
    FROM operator ORDER BY crew, id`
}

export async function equipmentModels() {
  return db()<{ id: string; cls: string; brand: string; model: string }[]>`
    SELECT id, class AS cls, brand, model FROM equipment_model ORDER BY class, id`
}

export async function delayCodesDetail() {
  return db()<(DelayCodeRow & { pinned: boolean; isActive: boolean })[]>`
    SELECT code, category, name, pinned, is_active FROM delay_code ORDER BY code`
}

export type QuickMessageRow = { code: string; kind: string; text: string; sort: number; isActive: boolean }

export async function quickMessages(sql: Sql = db(), activeOnly = false): Promise<QuickMessageRow[]> {
  return sql<QuickMessageRow[]>`
    SELECT code, kind, text, sort, is_active FROM quick_message
    WHERE ${activeOnly ? sql`is_active` : sql`true`} ORDER BY kind, sort, code`
}

// ------------------------------------------------------- tulis (CRUD) ---
type Sql = ReturnType<typeof db> | Tx

export async function modelClass(tx: Sql, modelId: string): Promise<string | null> {
  const [r] = await tx<{ class: string }[]>`SELECT class FROM equipment_model WHERE id = ${modelId}`
  return r?.class ?? null
}

export async function exists(
  tx: Sql,
  table: 'unit' | 'operator' | 'delay_code' | 'quick_message',
  key: string,
) {
  const col = table === 'unit' || table === 'operator' ? 'id' : 'code'
  const rows = await tx`SELECT 1 FROM ${tx(table)} WHERE ${tx(col)} = ${key}`
  return rows.length > 0
}

/** Versi baris unit/operator, dikunci sampai transaksi selesai. null = tidak ada. */
export async function lockVersion(tx: Sql, table: 'unit' | 'operator', id: string): Promise<Date | null> {
  const [r] = await tx<{ updatedAt: Date }[]>`SELECT updated_at FROM ${tx(table)} WHERE id = ${id} FOR UPDATE`
  return r?.updatedAt ?? null
}

function devicesOf(u: UnitUpdateInput) {
  return {
    gps_imei: u.gpsImei || null,
    fuel_flow_meter: u.fuelFlowMeter || null,
    dashcam: u.dashcam || null,
    tablet: u.tablet || null,
  }
}

export async function insertUnit(tx: Sql, u: UnitCreateInput, cls: string): Promise<void> {
  await tx`
    INSERT INTO unit (id, model_id, class, year, hm_start, haul_group, role, devices, is_active)
    VALUES (${u.id}, ${u.modelId}, ${cls}, ${u.year}, ${u.hmStart}, ${u.haulGroup ?? null}, ${isLoader(cls) ? 'loader' : null},
            ${tx.json(devicesOf(u))}, ${u.isActive})`
  // percakapan chat unit (seed membuatnya untuk unit bertablet)
  if (u.tablet)
    await tx`
      INSERT INTO conversation (id, kind, unit_id, title) VALUES (${`unit:${u.id}`}, 'unit', ${u.id}, ${u.id})
      ON CONFLICT (id) DO NOTHING`
}

/** Devices digabung ke yang lama: kunci lain (mis. payload_source) tetap. */
export async function updateUnit(tx: Sql, id: string, u: UnitUpdateInput, cls: string): Promise<boolean> {
  const rows = await tx`
    UPDATE unit SET model_id = ${u.modelId}, class = ${cls}, year = ${u.year}, hm_start = ${u.hmStart},
      haul_group = ${u.haulGroup === undefined ? tx`haul_group` : u.haulGroup},
      devices = devices || ${tx.json(devicesOf(u))}::jsonb, is_active = ${u.isActive}, updated_at = now()
    WHERE id = ${id} RETURNING id`
  if (rows.length > 0 && u.tablet)
    await tx`
      INSERT INTO conversation (id, kind, unit_id, title) VALUES (${`unit:${id}`}, 'unit', ${id}, ${id})
      ON CONFLICT (id) DO NOTHING`
  return rows.length > 0
}

/** Percakapan kosong & roster ikut dihapus; riwayat lain (FK) membuat DELETE gagal 23503. */
export async function deleteUnit(tx: Sql, id: string): Promise<boolean> {
  await tx`DELETE FROM conversation WHERE unit_id = ${id}`
  await tx`DELETE FROM unit_roster WHERE unit_id = ${id}`
  return (await tx`DELETE FROM unit WHERE id = ${id} RETURNING id`).length > 0
}

export async function activeFleetsOfLoader(tx: Sql, unitId: string): Promise<string[]> {
  const rows = await tx<{ name: string }[]>`
    SELECT name FROM fleet WHERE loader_unit_id = ${unitId} AND is_active ORDER BY id`
  return rows.map((r) => r.name)
}

/** Sesi tablet yang masih terbuka (belum logout) untuk unit atau operator ini. */
export async function openSession(tx: Sql, by: 'unit' | 'operator', id: string) {
  const [r] = await tx<{ unitId: string; operatorId: string }[]>`
    SELECT unit_id, operator_id FROM operator_session
    WHERE ${by === 'unit' ? tx`unit_id` : tx`operator_id`} = ${id} AND logout_at IS NULL
    ORDER BY login_at DESC LIMIT 1`
  return r ?? null
}

function simperOf(o: OperatorUpdateInput) {
  if (!o.simperNumber) return null
  const permits = (o.simperPermits ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  return { number: o.simperNumber, permits, expiry: o.simperExpiry }
}

export async function insertOperator(tx: Sql, o: OperatorCreateInput, pinHash: string): Promise<void> {
  const simper = simperOf(o)
  await tx`
    INSERT INTO operator (id, full_name, employee_no, crew, role, title, simper, pin_hash, is_active)
    VALUES (${o.id}, ${o.name}, ${o.employeeNo || null}, ${o.crew}, ${o.role}, ${o.title || null},
            ${simper ? tx.json(simper) : null}, ${pinHash}, ${o.isActive})`
}

/** `pinHash` null = PIN lama tetap. sim_profile tidak pernah disentuh. */
export async function updateOperator(
  tx: Sql,
  id: string,
  o: OperatorUpdateInput,
  pinHash: string | null,
): Promise<boolean> {
  const simper = simperOf(o)
  const rows = await tx`
    UPDATE operator SET full_name = ${o.name}, employee_no = ${o.employeeNo || null}, crew = ${o.crew},
      role = ${o.role}, title = ${o.title || null}, simper = ${simper ? tx.json(simper) : null},
      pin_hash = COALESCE(${pinHash}, pin_hash), is_active = ${o.isActive}, updated_at = now()
    WHERE id = ${id} RETURNING id`
  return rows.length > 0
}

export async function deleteOperator(tx: Sql, id: string): Promise<boolean> {
  return (await tx`DELETE FROM operator WHERE id = ${id} RETURNING id`).length > 0
}

export async function insertDelayCode(tx: Sql, c: DelayCodeCreateInput): Promise<void> {
  await tx`
    INSERT INTO delay_code (code, category, name, pinned, is_active)
    VALUES (${c.code}, ${c.category}, ${c.name}, ${c.pinned}, ${c.isActive})`
}

export async function updateDelayCode(tx: Sql, code: string, c: DelayCodeUpdateInput): Promise<boolean> {
  const rows = await tx`
    UPDATE delay_code SET category = ${c.category}, name = ${c.name}, pinned = ${c.pinned}, is_active = ${c.isActive}
    WHERE code = ${code} RETURNING code`
  return rows.length > 0
}

export async function deleteDelayCode(tx: Sql, code: string): Promise<boolean> {
  return (await tx`DELETE FROM delay_code WHERE code = ${code} RETURNING code`).length > 0
}

export async function insertQuickMessage(tx: Sql, q: QuickMessageCreateInput): Promise<void> {
  await tx`
    INSERT INTO quick_message (code, kind, text, sort, is_active)
    VALUES (${q.code}, ${q.kind}, ${q.text}, ${q.sort}, ${q.isActive})`
}

export async function updateQuickMessage(
  tx: Sql,
  code: string,
  q: QuickMessageUpdateInput,
): Promise<boolean> {
  const rows = await tx`
    UPDATE quick_message SET kind = ${q.kind}, text = ${q.text}, sort = ${q.sort}, is_active = ${q.isActive}
    WHERE code = ${code} RETURNING code`
  return rows.length > 0
}

export async function deleteQuickMessage(tx: Sql, code: string): Promise<boolean> {
  return (await tx`DELETE FROM quick_message WHERE code = ${code} RETURNING code`).length > 0
}

export async function audit(
  tx: Sql,
  actor: string,
  action: string,
  entity: string,
  id: string,
  data: Record<string, unknown>,
): Promise<void> {
  await tx`
    INSERT INTO audit_log (actor, action, entity, entity_id, data)
    VALUES (${actor}, ${action}, ${entity}, ${id}, ${tx.json(data as never)})`
}

export async function roadsDetail() {
  return db()<
    {
      id: string
      roadCode: string
      roadName: string
      kind: string
      lengthM: number
      speedLimitKmh: number
      widthM: number | null
      gradePct: number | null
    }[]
  >`
    SELECT id, road_code, road_name, kind, length_m, speed_limit_kmh, width_m, grade_pct FROM road_segment ORDER BY id`
}

export async function geofencesDetail() {
  return db()<
    {
      id: string
      name: string
      type: string
      speedLimitKmh: number | null
      materialCode: string | null
      loaderUnitId: string | null
      isActive: boolean
      updatedAt: Date
    }[]
  >`
    SELECT id, name, type, speed_limit_kmh, material_code, loader_unit_id, is_active, updated_at FROM geofence ORDER BY type, id`
}
