import 'server-only'
import { db } from '../../db'

export type DelayCodeRow = { code: string; category: 'standby' | 'delay' | 'maintenance'; name: string }

export async function delayCodes(): Promise<DelayCodeRow[]> {
  return db()<DelayCodeRow[]>`SELECT code, category, name FROM delay_code ORDER BY code`
}

/** Daftar operator tanpa data sensitif (sim_profile & PIN tidak pernah keluar). */
export async function operators() {
  return db()<{ id: string; name: string; crew: string; role: string; title: string | null }[]>`
    SELECT id, full_name AS name, crew, role, title FROM operator WHERE is_active ORDER BY id`
}

export async function unitsDetail() {
  return db()<
    {
      id: string
      cls: string
      modelId: string
      year: number | null
      hmStart: number
      devices: Record<string, string | null>
      fleetId: string | null
      isActive: boolean
    }[]
  >`
    SELECT u.id, u.class AS cls, u.model_id, u.year, u.hm_start, u.devices, fa.fleet_id, u.is_active
    FROM unit u LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL ORDER BY u.id`
}

export async function operatorsDetail() {
  return db()<
    {
      id: string
      name: string
      employeeNo: string | null
      crew: string
      role: string
      simper: { number: string; permits: string[]; expiry: string } | null
    }[]
  >`
    SELECT id, full_name AS name, employee_no, crew, role, simper FROM operator WHERE is_active ORDER BY crew, id`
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

export async function updateGeofence(
  id: string,
  patch: { isActive?: boolean; speedLimitKmh?: number | null; name?: string },
) {
  const sql = db()
  const [r] = await sql<{ id: string }[]>`
    UPDATE geofence SET
      is_active = coalesce(${patch.isActive ?? null}, is_active),
      speed_limit_kmh = CASE WHEN ${patch.speedLimitKmh === undefined} THEN speed_limit_kmh ELSE ${patch.speedLimitKmh ?? null} END,
      name = coalesce(${patch.name ?? null}, name),
      updated_at = now()
    WHERE id = ${id} RETURNING id`
  return r ?? null
}
