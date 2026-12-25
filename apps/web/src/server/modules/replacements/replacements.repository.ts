import 'server-only'
import { type FleetCalibration, HAULER_CLASSES, LOADER_CLASSES } from '@fms/shared'
import { db, type Tx } from '../../db'
import { orderLockKey } from '../dispatch/dispatch.repository'
import type { ModelSpecs } from '../fleets/fleets.repository'

export async function unitInfo(id: string): Promise<{ id: string; cls: string; modelId: string } | null> {
  const [r] = await db()<{ id: string; cls: string; modelId: string }[]>`
    SELECT id, class AS cls, model_id FROM unit WHERE id = ${id}`
  return r ?? null
}

export async function activeFleetOfLoader(unitId: string): Promise<string | null> {
  const [r] = await db()<{ id: string }[]>`
    SELECT id FROM fleet WHERE loader_unit_id = ${unitId} AND is_active ORDER BY id LIMIT 1`
  return r?.id ?? null
}

export async function openFleetOf(unitId: string): Promise<string | null> {
  const [r] = await db()<{ fleetId: string | null }[]>`
    SELECT fleet_id FROM fleet_assignment WHERE unit_id = ${unitId} AND ended_at IS NULL`
  return r?.fleetId ?? null
}

/** Perintah pengganti untuk breakdown ini (terbaru, belum dibatalkan). */
export async function replacementOrder(
  breakdownId: number,
): Promise<{ unitId: string; status: string } | null> {
  const [r] = await db()<{ unitId: string; status: string }[]>`
    SELECT unit_id, status FROM dispatch_order
    WHERE kind = 'assign_fleet' AND status <> 'cancelled' AND (target->>'breakdownId')::bigint = ${breakdownId}
    ORDER BY created_at DESC, id DESC LIMIT 1`
  return r ?? null
}

export type FleetRow = {
  id: string
  name: string
  isActive: boolean
  loaderUnitId: string | null
  /** null = fleet dikunci front tanpa excavator */
  loaderSpecs: ModelSpecs | null
  materialCode: string
  materialName: string
  calibration: FleetCalibration
  loadNode: string | null
  truckIds: string[]
}

export async function fleetRows(): Promise<FleetRow[]> {
  return db()<FleetRow[]>`
    SELECT f.id, f.name, f.is_active, f.loader_unit_id, m.specs AS loader_specs, f.material_code,
           mt.name AS material_name, f.calibration, coalesce(lg.node_id, r.from_node) AS load_node,
           coalesce((SELECT array_agg(fa.unit_id ORDER BY fa.unit_id) FROM fleet_assignment fa
                     WHERE fa.fleet_id = f.id AND fa.ended_at IS NULL), '{}') AS truck_ids
    FROM fleet f
    LEFT JOIN unit u ON u.id = f.loader_unit_id
    LEFT JOIN equipment_model m ON m.id = u.model_id
    JOIN material mt ON mt.code = f.material_code
    LEFT JOIN geofence lg ON lg.id = f.load_geofence_id
    LEFT JOIN route r ON r.id = f.haul_route_id
    ORDER BY f.id`
}

export type TruckRow = {
  unitId: string
  modelId: string
  fleetId: string | null
  specs: ModelSpecs
  operatorName: string | null
}

/**
 * Dump truck aktif + fleet terbuka + operator sesi terbuka (tablet atau simulasi). Truk yang masih
 * punya perintah pindah fleet belum diterima tidak ikut: perintah baru akan membatalkan perintah itu.
 */
export async function truckRows(): Promise<TruckRow[]> {
  return db()<TruckRow[]>`
    SELECT u.id AS unit_id, u.model_id, fa.fleet_id, m.specs,
           (SELECT o.full_name FROM operator_session s JOIN operator o ON o.id = s.operator_id
            WHERE s.unit_id = u.id AND s.logout_at IS NULL ORDER BY s.login_at DESC LIMIT 1) AS operator_name
    FROM unit u
    JOIN equipment_model m ON m.id = u.model_id
    LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    WHERE u.class = ANY(${HAULER_CLASSES}::text[]) AND u.is_active
      AND NOT EXISTS (SELECT 1 FROM dispatch_order d
                      WHERE d.unit_id = u.id AND d.kind = 'assign_fleet' AND d.status = 'sent')
    ORDER BY u.id`
}

/** Kunci unit pengganti sampai transaksi selesai, lalu cek lagi perintah pindah fleet yang belum diterima. */
export async function lockPendingAssign(tx: Tx, unitId: string): Promise<boolean> {
  // kunci yang sama dengan insertOrder: perintah biasa ke unit ini menunggu sampai penggantian selesai
  await tx`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${orderLockKey(unitId)}))) AS l`
  const rows = await tx`
    SELECT 1 FROM dispatch_order WHERE unit_id = ${unitId} AND kind = 'assign_fleet' AND status = 'sent' LIMIT 1`
  return rows.length > 0
}

/** Tutup assignment truk rusak di fleet itu. 0 baris = sudah dikeluarkan (permintaan kedua). */
export async function closeAssignment(tx: Tx, unitId: string, fleetId: string, at: Date): Promise<number> {
  const rows = await tx`
    UPDATE fleet_assignment SET ended_at = ${at}
    WHERE unit_id = ${unitId} AND ended_at IS NULL AND fleet_id = ${fleetId} RETURNING id`
  return rows.length
}

/**
 * Tutup perintah pindah fleet dan titik buang truk rusak. Pindah fleet yang sudah berlaku selesai (truknya memang
 * pindah saat diterima), yang lain dibatalkan. Kembali id yang dibatalkan. Dipanggil sebelum assignment ditulis dan
 * mengunci dari yang terbaru, urutan yang sama dengan worker saat perintah diterima.
 */
export async function closeOpenMoves(tx: Tx, unitId: string, at: Date): Promise<number[]> {
  const rows = await tx<{ id: number; status: string }[]>`
    WITH o AS (
      SELECT id, (status = 'sent' OR kind NOT IN ('assign_fleet', 'load_now')) AS waiting FROM dispatch_order
      WHERE unit_id = ${unitId} AND kind IN ('assign_fleet', 'load_now', 'next_load', 'dump_now', 'next_dump')
        AND status IN ('sent', 'acknowledged', 'in_progress')
      ORDER BY id DESC FOR UPDATE)
    UPDATE dispatch_order d
    SET status = CASE WHEN o.waiting THEN 'cancelled' ELSE 'completed' END,
        completed_at = CASE WHEN o.waiting THEN d.completed_at ELSE ${at} END
    FROM o WHERE d.id = o.id RETURNING d.id, d.status`
  return rows.filter((r) => r.status === 'cancelled').map((r) => r.id)
}

export async function insertDetachedAssignment(
  tx: Tx,
  p: { unitId: string; at: Date; actor: string; reason: string; breakdownId: number },
) {
  await tx`
    INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, assigned_by, reason, breakdown_id)
    VALUES (${p.unitId}, NULL, ${p.at}, ${p.actor}, ${p.reason}, ${p.breakdownId})`
}

export type LoaderOptionRow = {
  unitId: string
  modelId: string
  specs: ModelSpecs
  /** fleet aktif lain yang memakai excavator ini sebagai alat muat */
  fleetId: string | null
  fleetName: string | null
  fleetTruckIds: string[] | null
}

/** Excavator aktif + fleet aktif yang memakainya (selain fleet target), untuk Cari pengganti excavator. */
export async function loaderOptionRows(targetFleetId: string): Promise<LoaderOptionRow[]> {
  return db()<LoaderOptionRow[]>`
    SELECT u.id AS unit_id, u.model_id, m.specs, f.id AS fleet_id, f.name AS fleet_name,
           CASE WHEN f.id IS NULL THEN NULL ELSE
             coalesce((SELECT array_agg(fa.unit_id ORDER BY fa.unit_id) FROM fleet_assignment fa
                       WHERE fa.fleet_id = f.id AND fa.ended_at IS NULL), '{}') END AS fleet_truck_ids
    FROM unit u
    JOIN equipment_model m ON m.id = u.model_id
    LEFT JOIN fleet f ON f.loader_unit_id = u.id AND f.is_active AND f.id <> ${targetFleetId}
    WHERE u.class = ANY(${LOADER_CLASSES}::text[]) AND u.is_active
    ORDER BY u.id`
}

export type LoaderReplacementRow = {
  id: number
  breakdownId: number
  fleetId: string
  brokenUnitId: string
  replacementUnitId: string
  donorFleetId: string | null
  freedAreaIds: string[]
  prevCalibration: FleetCalibration
  returnedAt: Date | null
}

/** Penggantian excavator terbuka (belum dikembalikan) untuk breakdown ini. */
export async function openLoaderReplacement(breakdownId: number): Promise<LoaderReplacementRow | null> {
  const [r] = await db()<LoaderReplacementRow[]>`
    SELECT id, breakdown_id, fleet_id, broken_unit_id, replacement_unit_id, donor_fleet_id, freed_area_ids,
           prev_calibration, returned_at
    FROM loader_replacement WHERE breakdown_id = ${breakdownId} AND returned_at IS NULL`
  return r ?? null
}

export async function audit(tx: Tx, actor: string, id: number, data: Record<string, unknown>) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'breakdown_replace', 'breakdown', ${String(id)}, ${tx.json(data as never)})`
}
