/** SQL penugasan unit untuk tablet (kartu Arahan penugasan) dan tanda "diterima" per sesi operator. */
import { assignmentKind, supportTaskLabel } from '@fms/domain'
import { HAULER_CLASSES, type PendingAssign, type TabletAssignment } from '@fms/shared'
import type { Db } from '../client'

type FleetRow = {
  id: string
  name: string
  loaderUnitId: string | null
  isActive: boolean
  calibration: { ritase_per_truck_per_shift?: number; per_shift_est?: number } | null
  updatedAt: Date
  updatedBy: string | null
  updatedByName: string | null
  materialCode: string
  materialName: string
  materialUnit: string
  loadId: string | null
  loadName: string | null
  dumpId: string | null
  dumpName: string | null
}

const EMPTY: TabletAssignment = {
  kind: 'none',
  fleetId: null,
  fleetName: null,
  loader: null,
  load: null,
  dump: null,
  material: null,
  target: null,
  assignedBy: null,
  assignedAt: null,
  acknowledgedAt: null,
}

async function fleetRow(sql: Db, fleetId: string): Promise<FleetRow | null> {
  const [row] = await sql<FleetRow[]>`
    SELECT f.id, f.name, f.loader_unit_id, f.is_active, f.calibration, f.updated_at, f.updated_by,
           au.full_name AS updated_by_name,
           m.code AS material_code, m.name AS material_name, m.unit AS material_unit,
           lg.id AS load_id, lg.name AS load_name, dg.id AS dump_id, dg.name AS dump_name
    FROM fleet f
    JOIN material m ON m.code = f.material_code
    LEFT JOIN geofence lg ON lg.id = f.load_geofence_id
    LEFT JOIN geofence dg ON dg.id = f.dump_geofence_id
    LEFT JOIN app_user au ON au.id = f.updated_by
    WHERE f.id = ${fleetId}`
  return row ?? null
}

function fleetPlace(f: FleetRow): Pick<TabletAssignment, 'load' | 'dump' | 'material'> {
  return {
    load: f.loadId ? { id: f.loadId, name: f.loadName ?? f.loadId } : null,
    dump: f.dumpId ? { id: f.dumpId, name: f.dumpName ?? f.dumpId } : null,
    material: { code: f.materialCode, name: f.materialName, unit: f.materialUnit },
  }
}

/**
 * Perintah Assign yang belum berlaku untuk unit: next_dump/next_load yang masih `sent` atau `in_progress`
 * (menunggu muat/buang berikutnya). Perintah terbaru yang menang, jadi paling banyak satu.
 */
export async function pendingAssignFor(sql: Db, unitId: string): Promise<PendingAssign | null> {
  const [r] = await sql<
    {
      id: number
      kind: PendingAssign['kind']
      status: string
      target: { dumpName?: string; loaderUnitId?: string; label?: string } | null
    }[]
  >`
    SELECT id, kind, status, target FROM dispatch_order
    WHERE unit_id = ${unitId} AND kind IN ('next_dump', 'next_load') AND status IN ('sent', 'in_progress')
    ORDER BY created_at DESC, id DESC LIMIT 1`
  if (!r) return null
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    dumpName: r.target?.dumpName ?? null,
    loaderUnitId: r.target?.loaderUnitId ?? null,
    fleetName: r.target?.label ?? null,
  }
}

/**
 * Penugasan unit untuk kartu Arahan penugasan. Dump truck dari `fleet_assignment` terbuka, alat muat dari fleet
 * dengan `loader_unit_id` = unit (yang aktif diutamakan), unit support dari `unit.role`. Fleet alat muat yang
 * nonaktif tetap disebut (`kind 'none'` dengan `fleetId`/`fleetName`) supaya kartu bisa bilang fleet mana.
 */
export async function assignmentFor(sql: Db, unitId: string): Promise<TabletAssignment> {
  const [unit] = await sql<{ class: string; role: string | null }[]>`
    SELECT class, role FROM unit WHERE id = ${unitId}`
  if (!unit) return { ...EMPTY }

  const [open] = await sql<
    {
      fleetId: string | null
      startedAt: Date
      assignedBy: string | null
      assignedByName: string | null
      acknowledgedAt: Date | null
      dumpId: string | null
      dumpName: string | null
    }[]
  >`
    SELECT fa.fleet_id, fa.started_at, fa.assigned_by, au.full_name AS assigned_by_name, fa.acknowledged_at,
           og.id AS dump_id, og.name AS dump_name
    FROM fleet_assignment fa
    LEFT JOIN app_user au ON au.id = fa.assigned_by
    LEFT JOIN geofence og ON og.id = fa.dump_geofence_id
    WHERE fa.unit_id = ${unitId} AND fa.ended_at IS NULL`
  const [loaderFleet] =
    unit.role === 'loader'
      ? await sql<{ id: string; isActive: boolean }[]>`
          SELECT id, is_active FROM fleet WHERE loader_unit_id = ${unitId} ORDER BY is_active DESC, length(id), id LIMIT 1`
      : []

  const kind = assignmentKind({
    cls: unit.class,
    role: unit.role,
    truckFleetId: open?.fleetId ?? null,
    loaderFleetActive: loaderFleet ? loaderFleet.isActive : null,
  })

  if (kind === 'support') return { ...EMPTY, kind, task: supportTaskLabel(unit.role) ?? undefined }

  if (kind === 'fleet' && open?.fleetId) {
    const f = await fleetRow(sql, open.fleetId)
    if (!f) return { ...EMPTY }
    // fleet dikunci front: excavator tidak dipantau, kartu alat muat cuma untuk fleet lama yang masih punya unit
    const [loaderOp] = f.loaderUnitId
      ? await sql<{ fullName: string }[]>`
          SELECT o.full_name FROM operator_session s JOIN operator o ON o.id = s.operator_id
          WHERE s.unit_id = ${f.loaderUnitId} AND s.logout_at IS NULL
          ORDER BY s.login_at DESC LIMIT 1`
      : []
    const ritase = Math.round(Number(f.calibration?.ritase_per_truck_per_shift ?? 0))
    const place = fleetPlace(f)
    return {
      kind,
      fleetId: f.id,
      fleetName: f.name,
      loader: f.loaderUnitId ? { unitId: f.loaderUnitId, operatorName: loaderOp?.fullName ?? null } : null,
      ...place,
      // titik buang khusus truk ini (Assign) menggantikan titik buang fleet
      dump: open.dumpId ? { id: open.dumpId, name: open.dumpName ?? open.dumpId } : place.dump,
      dumpOverridden: open.dumpId !== null,
      pending: await pendingAssignFor(sql, unitId),
      target: ritase > 0 ? { ritase } : null,
      assignedBy: open.assignedBy
        ? { id: open.assignedBy, name: open.assignedByName ?? open.assignedBy }
        : null,
      assignedAt: open.startedAt.toISOString(),
      acknowledgedAt: open.acknowledgedAt?.toISOString() ?? null,
    }
  }

  if (loaderFleet) {
    const f = await fleetRow(sql, loaderFleet.id)
    if (!f) return { ...EMPTY }
    if (kind !== 'loader') return { ...EMPTY, fleetId: f.id, fleetName: f.name }
    const trucks = await sql<{ unitId: string }[]>`
      SELECT unit_id FROM fleet_assignment WHERE fleet_id = ${f.id} AND ended_at IS NULL ORDER BY unit_id`
    const production = Number(f.calibration?.per_shift_est ?? 0)
    return {
      kind,
      fleetId: f.id,
      fleetName: f.name,
      loader: null,
      ...fleetPlace(f),
      target: production > 0 ? { production, unit: f.materialUnit } : null,
      trucks: trucks.map((t) => t.unitId),
      assignedBy: f.updatedBy ? { id: f.updatedBy, name: f.updatedByName ?? f.updatedBy } : null,
      assignedAt: f.updatedBy ? f.updatedAt.toISOString() : null,
      acknowledgedAt: null,
    }
  }

  return { ...EMPTY }
}

/**
 * Catat penugasan fleet diterima operator. Idempoten per sesi: jam terima cuma ditulis kalau belum ada atau lebih
 * awal dari login sesi ini. Kembalikan jam terima yang berlaku, null kalau unit tidak punya penugasan fleet.
 */
export async function acknowledgeAssignment(
  sql: Db,
  p: { unitId: string; operatorId: string; at: Date; sessionLoginAt: Date },
): Promise<Date | null> {
  const [updated] = await sql<{ acknowledgedAt: Date }[]>`
    UPDATE fleet_assignment SET acknowledged_at = ${p.at}, acknowledged_by = ${p.operatorId}
    WHERE unit_id = ${p.unitId} AND ended_at IS NULL AND fleet_id IS NOT NULL
      AND (acknowledged_at IS NULL OR acknowledged_at < ${p.sessionLoginAt})
    RETURNING acknowledged_at`
  if (updated) return updated.acknowledgedAt
  const [existing] = await sql<{ acknowledgedAt: Date | null }[]>`
    SELECT acknowledged_at FROM fleet_assignment
    WHERE unit_id = ${p.unitId} AND ended_at IS NULL AND fleet_id IS NOT NULL`
  return existing?.acknowledgedAt ?? null
}

export type OpenTruckSession = {
  unitId: string
  operatorName: string
  loginAt: Date
  acknowledgedAt: Date | null
}

/** Sesi tablet terbuka di dump truck + jam terima penugasan terbukanya (lencana papan Dispatch). Sesi sim tidak. */
export async function openTruckSessions(sql: Db): Promise<OpenTruckSession[]> {
  const rows = await sql<OpenTruckSession[]>`
    SELECT s.unit_id, o.full_name AS operator_name, s.login_at, fa.acknowledged_at
    FROM operator_session s
    JOIN unit u ON u.id = s.unit_id
    JOIN operator o ON o.id = s.operator_id
    LEFT JOIN fleet_assignment fa ON fa.unit_id = s.unit_id AND fa.ended_at IS NULL
    WHERE s.logout_at IS NULL AND s.source = 'tablet' AND u.class = ANY(${HAULER_CLASSES}::text[]) AND u.role IS NULL
    ORDER BY s.unit_id`
  return [...rows]
}
