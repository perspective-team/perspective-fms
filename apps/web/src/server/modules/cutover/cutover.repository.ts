import 'server-only'
import { stateSeconds } from '@fms/db'
import type { ShiftInfo } from '@fms/domain'
import type { UnitStatus } from '@fms/shared'
import { db, type Tx } from '../../db'
import { listAccountNames } from '../activity/activity.repository'
import type { CorrectionOf, ShiftKey } from './cutover.schema'

// ------------------------------------------------------------------ tutup shift

/** Unit yang operator tabletnya masih login dari shift itu: HM akhir dan ringkasannya baru ditulis saat keluar. */
export async function openTabletUnits(tx: Tx, s: ShiftKey): Promise<string[]> {
  const rows = await tx<{ unitId: string }[]>`
    SELECT DISTINCT unit_id FROM operator_session
    WHERE shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode} AND logout_at IS NULL AND source = 'tablet'
    ORDER BY unit_id`
  return rows.map((r) => r.unitId)
}

export async function insertClose(tx: Tx, s: ShiftKey, actor: string, at: Date): Promise<void> {
  await tx`
    INSERT INTO shift_close (shift_date, shift_code, closed_by, closed_at)
    VALUES (${s.shiftDate}, ${s.shiftCode}, ${actor}, ${at})`
}

export async function deleteClose(tx: Tx, s: ShiftKey): Promise<boolean> {
  const rows = await tx`
    DELETE FROM shift_close WHERE shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode} RETURNING 1`
  return rows.length > 0
}

export async function closesSince(date: string) {
  const rows = await db()<{ shiftDate: string; shiftCode: 'DS' | 'NS'; closedAt: Date; closedBy: string }[]>`
    SELECT shift_date::text AS shift_date, shift_code, closed_at, closed_by FROM shift_close
    WHERE shift_date >= ${date}`
  return named(rows, 'closedBy')
}

/** Id akun jadi nama. Dari core: `app_user` site cuma memuat akun yang punya akses ke site ini, bukan admin pusat. */
async function named<K extends string, T extends Record<K, string>>(
  rows: readonly T[],
  key: K,
): Promise<T[]> {
  if (rows.length === 0) return []
  const names = new Map((await listAccountNames()).map((a) => [a.id, a.name]))
  return rows.map((r) => ({ ...r, [key]: names.get(r[key]) ?? r[key] }))
}

// ------------------------------------------------------------------------ baca

export async function units(s: ShiftInfo, to: Date) {
  const secs = (await stateSeconds(db(), s.start, to)).query
  return db()<
    { unitId: string; cls: string; fuelL: number; operatingS: number; idleS: number; breakdownS: number }[]
  >`
    WITH st AS (
      SELECT unit_id,
             sum(seconds) FILTER (WHERE status = 'operating') AS operating,
             sum(seconds) FILTER (WHERE status IN ('standby', 'delay')) AS idle,
             sum(seconds) FILTER (WHERE status IN ('breakdown', 'maintenance')) AS breakdown
      FROM (${secs}) x GROUP BY unit_id
    ), f AS (
      SELECT unit_id, sum(fuel_used_l) AS liters FROM fuel_hourly
      WHERE hour_start >= ${s.start} AND hour_start < ${s.end} GROUP BY unit_id
    )
    SELECT u.id AS unit_id, u.class AS cls, coalesce(f.liters, 0)::float8 AS fuel_l,
           coalesce(st.operating, 0)::float8 AS operating_s, coalesce(st.idle, 0)::float8 AS idle_s,
           coalesce(st.breakdown, 0)::float8 AS breakdown_s
    FROM unit u LEFT JOIN st ON st.unit_id = u.id LEFT JOIN f ON f.unit_id = u.id
    WHERE u.is_active ORDER BY u.id`
}

export async function trips(s: ShiftKey, unitId: string | null = null) {
  return db()<
    {
      id: number
      unitId: string
      operatorId: string | null
      operatorName: string | null
      dumpEndAt: Date
      payload: number
      materialCode: string
      materialName: string
      materialUnit: string
      loadGeofenceId: string | null
      loadName: string | null
      dumpGeofenceId: string | null
      dumpName: string | null
      status: 'valid' | 'suspect' | 'manual'
      suspectReason: string | null
    }[]
  >`
    SELECT c.id, c.unit_id, c.operator_id, o.full_name AS operator_name, c.dump_end_at, c.payload::float8 AS payload,
           c.material_code, m.name AS material_name, m.unit AS material_unit, c.load_geofence_id, l.name AS load_name,
           c.dump_geofence_id, d.name AS dump_name, c.status, c.suspect_reason
    FROM cycle c JOIN material m ON m.code = c.material_code
    LEFT JOIN operator o ON o.id = c.operator_id
    LEFT JOIN geofence l ON l.id = c.load_geofence_id
    LEFT JOIN geofence d ON d.id = c.dump_geofence_id
    WHERE c.shift_date = ${s.shiftDate} AND c.shift_code = ${s.shiftCode}
      AND (${unitId}::text IS NULL OR c.unit_id = ${unitId})
    ORDER BY c.dump_end_at DESC, c.id`
}

export async function sessions(s: ShiftKey) {
  return db()<
    {
      id: number
      unitId: string
      operatorId: string
      operatorName: string
      loginAt: Date
      logoutAt: Date | null
      hmLogin: number | null
      hmLogout: number | null
    }[]
  >`
    SELECT s.id, s.unit_id, s.operator_id, o.full_name AS operator_name, s.login_at, s.logout_at,
           s.hm_login::float8 AS hm_login, s.hm_logout::float8 AS hm_logout
    FROM operator_session s JOIN operator o ON o.id = s.operator_id
    WHERE s.shift_date = ${s.shiftDate} AND s.shift_code = ${s.shiftCode}
    ORDER BY s.login_at, s.id`
}

export async function history(s: ShiftKey) {
  const rows = await db()<
    { id: number; at: Date; actor: string; action: string; data: Record<string, unknown> }[]
  >`
    SELECT id, ts AS at, coalesce(actor, '-') AS actor, action, data FROM audit_log
    WHERE entity = 'shift' AND entity_id = ${`${s.shiftDate}:${s.shiftCode}`}
    ORDER BY ts DESC, id DESC`
  return named(rows, 'actor')
}

export type StateRow = {
  id: number
  unitId: string
  status: UnitStatus
  reasonCode: string | null
  startedAt: Date
  endedAt: Date | null
  source: string
  operatorName: string | null
}

export async function states(s: ShiftKey, unitId: string | null = null) {
  return db()<StateRow[]>`
    SELECT l.id, l.unit_id, l.status, l.reason_code, l.started_at, l.ended_at, l.source, o.full_name AS operator_name
    FROM unit_state_log l LEFT JOIN operator o ON o.id = l.operator_id
    WHERE l.shift_date = ${s.shiftDate} AND l.shift_code = ${s.shiftCode}
      AND (${unitId}::text IS NULL OR l.unit_id = ${unitId})
    ORDER BY l.unit_id, l.started_at DESC`
}

// --------------------------------------------------------------------- ritase

const TRIP_COLS = ['operator_id', 'material_code', 'payload', 'load_geofence_id', 'dump_geofence_id'] as const

export async function tripForUpdate(tx: Tx, s: ShiftKey, id: number) {
  const [r] = await tx<
    {
      unitId: string
      status: string
      suspectReason: string | null
      dumpEndAt: Date
      operatorId: string | null
      materialCode: string
      payload: number
      loadGeofenceId: string | null
      dumpGeofenceId: string | null
    }[]
  >`
    SELECT unit_id, status, suspect_reason, dump_end_at, ${tx(TRIP_COLS)} FROM cycle
    WHERE id = ${id} AND shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode} FOR UPDATE`
  return r ?? null
}

/** Kolom fleet yang memuat di front itu (yang aktif didahulukan). */
const fleetOf = (tx: Tx, col: 'id' | 'loader_unit_id' | 'haul_route_id', loadGeofenceId: string | null) =>
  tx`(SELECT ${tx(col)} FROM fleet WHERE load_geofence_id = ${loadGeofenceId} ORDER BY is_active DESC, id LIMIT 1)`

/** Alat muat ritase itu, supaya ringkasan operatornya ikut dihitung ulang. */
export async function tripLoader(tx: Tx, id: number): Promise<string | null> {
  const [r] = await tx<
    { loader: string | null }[]
  >`SELECT loader_unit_id AS loader FROM cycle WHERE id = ${id}`
  return r?.loader ?? null
}

/** Fleet dan alat muat mengikuti front muatnya. Front tanpa fleet: fleet lama dipertahankan. */
export async function updateTrip(tx: Tx, c: CorrectionOf<'cycle_edit'>): Promise<void> {
  await tx`
    UPDATE cycle SET operator_id = ${c.operatorId}, material_code = ${c.materialCode}, payload = ${c.payload},
           fleet_id = CASE WHEN load_geofence_id IS DISTINCT FROM ${c.loadGeofenceId}
             THEN coalesce(${fleetOf(tx, 'id', c.loadGeofenceId)}, fleet_id) ELSE fleet_id END,
           loader_unit_id = CASE WHEN load_geofence_id IS DISTINCT FROM ${c.loadGeofenceId}
             THEN ${fleetOf(tx, 'loader_unit_id', c.loadGeofenceId)} ELSE loader_unit_id END,
           load_geofence_id = ${c.loadGeofenceId}, dump_geofence_id = ${c.dumpGeofenceId}, status = 'manual'
    WHERE id = ${c.id}`
}

export async function setTripStatus(tx: Tx, id: number, status: 'suspect' | 'manual', reason: string | null) {
  await tx`UPDATE cycle SET status = ${status}, suspect_reason = ${reason} WHERE id = ${id}`
}

/** Jarak angkut = panjang rute fleet front itu: tanpa jarak, ton km dan fuel ratio laporan hauling meleset. */
export async function insertTrip(tx: Tx, c: CorrectionOf<'cycle_add'>): Promise<number> {
  const at = new Date(c.dumpEndAt)
  const [r] = await tx<{ id: number }[]>`
    INSERT INTO cycle (unit_id, operator_id, fleet_id, loader_unit_id, material_code, load_geofence_id,
                       dump_geofence_id, shift_date, shift_code, load_end_at, dump_end_at, payload, distance_loaded_m,
                       status, source)
    VALUES (${c.unitId}, ${c.operatorId}, ${fleetOf(tx, 'id', c.loadGeofenceId)},
            ${fleetOf(tx, 'loader_unit_id', c.loadGeofenceId)}, ${c.materialCode}, ${c.loadGeofenceId}, ${c.dumpGeofenceId}, ${c.shiftDate}, ${c.shiftCode}, ${at}, ${at},
            ${c.payload}, (SELECT round(length_m) FROM route WHERE id = ${fleetOf(tx, 'haul_route_id', c.loadGeofenceId)}),
            'manual', 'manual')
    RETURNING id`
  return r?.id ?? 0
}

// ------------------------------------------------------------------- fuel, HM

export async function fuelTotal(tx: Tx, unitId: string, s: ShiftInfo): Promise<number> {
  const [r] = await tx<{ liters: number }[]>`
    SELECT coalesce(sum(fuel_used_l), 0)::float8 AS liters FROM fuel_hourly
    WHERE unit_id = ${unitId} AND hour_start >= ${s.start} AND hour_start < ${s.end}`
  return r?.liters ?? 0
}

/** Pemakaian tiap jam diskala sebanding supaya totalnya jadi `liters`. Shift tanpa pemakaian: masuk jam pertama. */
export async function scaleFuel(tx: Tx, unitId: string, s: ShiftInfo, from: number, liters: number) {
  if (from > 0) {
    const k = liters / from
    await tx`
      UPDATE fuel_hourly SET fuel_used_l = fuel_used_l * ${k}::float8, idle_fuel_l = idle_fuel_l * ${k}::float8
      WHERE unit_id = ${unitId} AND hour_start >= ${s.start} AND hour_start < ${s.end}`
    return
  }
  await tx`
    INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l)
    VALUES (${unitId}, date_trunc('hour', ${s.start}::timestamptz + interval '59 minutes 59 seconds'), ${liters})
    ON CONFLICT (unit_id, hour_start) DO UPDATE SET fuel_used_l = EXCLUDED.fuel_used_l`
}

export async function sessionForUpdate(tx: Tx, s: ShiftKey, id: number) {
  const [r] = await tx<
    { unitId: string; logoutAt: Date | null; hmLogin: number | null; hmLogout: number | null }[]
  >`
    SELECT unit_id, logout_at, hm_login::float8 AS hm_login, hm_logout::float8 AS hm_logout FROM operator_session
    WHERE id = ${id} AND shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode} FOR UPDATE`
  return r ?? null
}

export async function updateSessionHm(tx: Tx, c: CorrectionOf<'session_hm'>): Promise<void> {
  await tx`
    UPDATE operator_session SET hm_login = ${c.hmLogin}, hm_logout = ${c.hmLogout},
           hm_logout_source = CASE WHEN hm_logout IS DISTINCT FROM ${c.hmLogout}::numeric
             THEN CASE WHEN ${c.hmLogout}::numeric IS NULL THEN NULL ELSE 'dispatcher' END
             ELSE hm_logout_source END,
           summary = CASE WHEN summary IS NULL THEN NULL
             ELSE summary || jsonb_build_object('hmStart', ${c.hmLogin}::numeric, 'hmEnd', ${c.hmLogout}::numeric) END
    WHERE id = ${c.id}`
}

/** Sesi unit di shift ini yang sudah punya ringkasan (dihitung ulang sesudah ritase atau status berubah). */
export async function summarizedSessions(tx: Tx, s: ShiftKey, unitId: string) {
  return tx<
    { id: number; loginAt: Date; workSeconds: number; hmLogin: number | null; hmLogout: number | null }[]
  >`
    SELECT id, login_at, (summary->>'workSeconds')::float8 AS work_seconds, hm_login::float8 AS hm_login,
           hm_logout::float8 AS hm_logout
    FROM operator_session
    WHERE unit_id = ${unitId} AND shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode}
      AND summary->>'workSeconds' IS NOT NULL`
}

export async function saveSummary(tx: Tx, id: number, summary: unknown): Promise<void> {
  await tx`UPDATE operator_session SET summary = ${tx.json(summary as never)} WHERE id = ${id}`
}

// --------------------------------------------------------------------- status

type LogRow = {
  id: number
  status: UnitStatus
  reasonCode: string | null
  startedAt: Date
  endedAt: Date | null
  operatorId: string | null
}

export async function statesInRange(tx: Tx, unitId: string, from: Date, to: Date) {
  return tx<LogRow[]>`
    SELECT id, status, reason_code, started_at, ended_at, operator_id FROM unit_state_log
    WHERE unit_id = ${unitId} AND started_at < ${to} AND (ended_at IS NULL OR ended_at > ${from})
    ORDER BY started_at FOR UPDATE`
}

/** Ganti status di [from, to): interval yang lewat batas dipotong, yang di dalam diganti satu interval baru per operator. */
export async function replaceStates(tx: Tx, c: CorrectionOf<'status'>, rows: readonly LogRow[]) {
  const from = new Date(c.from)
  const to = new Date(c.to)
  // operator berganti di tengah rentang: jamnya tetap milik masing-masing
  const turns = rows
    .filter((r, i) => i === 0 || r.operatorId !== rows[i - 1]?.operatorId)
    .map((r, i) => ({ operatorId: r.operatorId, start: i === 0 ? from : r.startedAt }))
  for (const r of rows) {
    const before = r.startedAt < from
    const after = r.endedAt != null && r.endedAt > to
    if (after && before) {
      await tx`
        INSERT INTO unit_state_log (unit_id, status, activity, reason_code, started_at, ended_at, source, operator_id,
                                    shift_date, shift_code)
        SELECT unit_id, status, activity, reason_code, ${to}, ended_at, source, operator_id, shift_date, shift_code
        FROM unit_state_log WHERE id = ${r.id}`
    }
    if (before) await tx`UPDATE unit_state_log SET ended_at = ${from} WHERE id = ${r.id}`
    else if (after) await tx`UPDATE unit_state_log SET started_at = ${to} WHERE id = ${r.id}`
    else await tx`DELETE FROM unit_state_log WHERE id = ${r.id}`
  }
  for (const [i, t] of turns.entries()) {
    await tx`
      INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, source, operator_id, shift_date,
                                  shift_code)
      VALUES (${c.unitId}, ${c.status}, ${c.reasonCode}, ${t.start}, ${turns[i + 1]?.start ?? to}, 'dispatcher',
              ${t.operatorId}, ${c.shiftDate}, ${c.shiftCode})`
  }
}
