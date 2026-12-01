import 'server-only'
import { loadMaterials, loadModelPayloads, type MaterialRow, materialUsage } from '@fms/db'
import {
  HAULER_CLASSES,
  type MaterialCreateInput,
  type MaterialPatchInput,
  type MaterialUsage,
  type TruckModelLite,
} from '@fms/shared'
import { db, type Tx } from '../../db'

type Sql = ReturnType<typeof db> | Tx

export const list = (sql: Sql = db()) => loadMaterials(sql)
export const payloads = (sql: Sql = db()) => loadModelPayloads(sql)
export const usage = (since: Date, sql: Sql = db()) => materialUsage(sql, since)

export async function truckModels(sql: Sql = db()): Promise<TruckModelLite[]> {
  return sql<TruckModelLite[]>`
    SELECT id, brand, model FROM equipment_model WHERE class = ANY(${HAULER_CLASSES}::text[]) ORDER BY id`
}

export async function findForUpdate(tx: Sql, code: string): Promise<MaterialRow | null> {
  const [row] = await tx<MaterialRow[]>`
    SELECT code, name, kind, unit, density_t_per_bcm::float8 AS density_t_per_bcm, color, sort, is_active,
           updated_at, updated_by
    FROM material WHERE code = ${code} FOR UPDATE`
  return row ?? null
}

export async function exists(tx: Sql, code: string): Promise<boolean> {
  const rows = await tx`SELECT 1 FROM material WHERE code = ${code}`
  return rows.length > 0
}

export async function insert(tx: Sql, m: MaterialCreateInput, actor: string, at: Date): Promise<void> {
  await tx`
    INSERT INTO material (code, name, kind, unit, density_t_per_bcm, color, sort, is_active, updated_at, updated_by)
    VALUES (${m.code}, ${m.name}, ${m.kind}, ${m.unit}, ${m.densityTPerBcm}, ${m.color}, ${m.sort}, ${m.isActive},
            ${at}, ${actor})`
}

export async function update(
  tx: Sql,
  code: string,
  m: MaterialRow,
  patch: MaterialPatchInput,
  actor: string,
  at: Date,
): Promise<void> {
  await tx`
    UPDATE material SET
      name = ${patch.name ?? m.name},
      kind = ${patch.kind ?? m.kind},
      unit = ${patch.unit ?? m.unit},
      density_t_per_bcm = ${patch.densityTPerBcm !== undefined ? patch.densityTPerBcm : m.densityTPerBcm},
      color = ${patch.color ?? m.color},
      sort = ${patch.sort ?? m.sort},
      is_active = ${patch.isActive ?? m.isActive},
      updated_at = ${at},
      updated_by = ${actor}
    WHERE code = ${code}`
}

/** Ganti seluruh payload material ini dengan daftar baru. */
export async function replacePayloads(
  tx: Sql,
  code: string,
  list: { modelId: string; payload: number }[],
): Promise<void> {
  await tx`DELETE FROM model_payload WHERE material_code = ${code}`
  if (list.length === 0) return
  await tx`INSERT INTO model_payload ${tx(list.map((p) => ({ modelId: p.modelId, materialCode: code, payload: p.payload })))}`
}

export async function removeMaterial(tx: Sql, code: string): Promise<void> {
  await tx`DELETE FROM model_payload WHERE material_code = ${code}`
  await tx`DELETE FROM material WHERE code = ${code}`
}

const ZERO: MaterialUsage = {
  fleets: 0,
  activeFleetIds: [],
  geofences: 0,
  cycles: 0,
  cycles30d: 0,
  targets: 0,
}

/** Pemakaian satu material (cycles30d tidak dipakai untuk kunci, jadi dihitung sejak awal). */
export async function usageOf(tx: Sql, code: string): Promise<MaterialUsage> {
  return (await materialUsage(tx, new Date(0))).get(code) ?? ZERO
}

/** Model dump truck yang punya payload minimal untuk satu material. */
export async function modelsWithPayload(tx: Sql): Promise<string[]> {
  const rows = await tx<{ modelId: string }[]>`
    SELECT DISTINCT model_id FROM model_payload ORDER BY model_id`
  return rows.map((r) => r.modelId)
}

export async function dumpTruckModelIds(tx: Sql): Promise<string[]> {
  return (await truckModels(tx)).map((m) => m.id)
}

export async function audit(
  tx: Sql,
  actor: string,
  action: 'material_create' | 'material_update' | 'material_delete',
  code: string,
  data: Record<string, unknown>,
): Promise<void> {
  await tx`
    INSERT INTO audit_log (actor, action, entity, entity_id, data)
    VALUES (${actor}, ${action}, 'material', ${code}, ${tx.json(data as never)})`
}
