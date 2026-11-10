/** Material + payload per model: SQL baca bersama untuk web (API, laporan) dan worker. */
import type { PayloadRow } from '@fms/domain'
import type { MaterialColor, MaterialKind, MaterialUnit, MaterialUsage } from '@fms/shared'
import type { Db, DbTx } from '../client'

export type MaterialRow = {
  code: string
  name: string
  kind: MaterialKind
  unit: MaterialUnit
  densityTPerBcm: number | null
  color: MaterialColor
  sort: number
  isActive: boolean
  updatedAt: Date | null
  updatedBy: string | null
}

export async function loadMaterials(sql: Db | DbTx): Promise<MaterialRow[]> {
  return sql<MaterialRow[]>`
    SELECT code, name, kind, unit, density_t_per_bcm::float8 AS density_t_per_bcm, color, sort, is_active,
           updated_at, updated_by
    FROM material ORDER BY sort, code`
}

/** Urut model, lalu urutan material, lalu kode: baris pertama model = fallback `nominalPayload`. */
export async function loadModelPayloads(sql: Db | DbTx): Promise<PayloadRow[]> {
  return sql<PayloadRow[]>`
    SELECT mp.model_id, mp.material_code, mp.payload::float8 AS payload
    FROM model_payload mp JOIN material m ON m.code = mp.material_code
    ORDER BY mp.model_id, m.sort, mp.material_code`
}

/** Pemakaian tiap material. `cycles30d` = ritase dengan dump_end_at >= since. */
export async function materialUsage(sql: Db | DbTx, since: Date): Promise<Map<string, MaterialUsage>> {
  const rows = await sql<(MaterialUsage & { code: string })[]>`
    SELECT m.code,
           (SELECT count(*)::int FROM fleet f WHERE f.material_code = m.code) AS fleets,
           coalesce((SELECT array_agg(f.id ORDER BY f.id) FROM fleet f
                     WHERE f.material_code = m.code AND f.is_active), '{}') AS active_fleet_ids,
           (SELECT count(*)::int FROM geofence g WHERE g.material_code = m.code) AS geofences,
           (SELECT count(*)::int FROM cycle c WHERE c.material_code = m.code) AS cycles,
           (SELECT count(*)::int FROM cycle c WHERE c.material_code = m.code AND c.dump_end_at >= ${since}) AS cycles30d,
           (SELECT count(*)::int FROM shift_target t WHERE t.material_code = m.code)
             + (SELECT count(*)::int FROM site_setting s WHERE s.key = 'targets' AND s.value ? m.code) AS targets
    FROM material m ORDER BY m.sort, m.code`
  return new Map(
    rows.map((r) => [
      r.code,
      {
        fleets: r.fleets,
        activeFleetIds: r.activeFleetIds,
        geofences: r.geofences,
        cycles: r.cycles,
        cycles30d: r.cycles30d,
        targets: r.targets,
      },
    ]),
  )
}
