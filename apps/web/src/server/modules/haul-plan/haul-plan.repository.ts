import 'server-only'
import type { HaulType } from '@fms/shared'
import { db, type Tx } from '../../db'

export type StoredPlan = { month: string; planTon: number; reportedTon: number | null }

export async function year(haulType: HaulType, y: number): Promise<StoredPlan[]> {
  return db()<StoredPlan[]>`
    SELECT to_char(month, 'YYYY-MM') AS month, plan_ton, reported_ton FROM haul_plan
    WHERE haul_type = ${haulType} AND month >= make_date(${y}, 1, 1) AND month < make_date(${y + 1}, 1, 1)
    ORDER BY month`
}

/** Tahun yang punya plan jenis ini. */
export async function years(haulType: HaulType): Promise<number[]> {
  const rows = await db()<{ y: number }[]>`
    SELECT DISTINCT extract(year FROM month)::int AS y FROM haul_plan WHERE haul_type = ${haulType}`
  return rows.map((r) => r.y)
}

export async function byMonths(
  haulType: HaulType,
  months: string[],
  sql: Tx | ReturnType<typeof db> = db(),
): Promise<StoredPlan[]> {
  if (months.length === 0) return []
  return sql<StoredPlan[]>`
    SELECT to_char(month, 'YYYY-MM') AS month, plan_ton, reported_ton FROM haul_plan
    WHERE haul_type = ${haulType} AND to_char(month, 'YYYY-MM') IN ${sql(months)}`
}

/** Dua import bersamaan antre di sini, jadi nilai lama di audit_log selalu yang benar-benar ditimpa. Baca tidak tertahan. */
export async function lock(tx: Tx) {
  await tx`LOCK TABLE haul_plan IN SHARE ROW EXCLUSIVE MODE`
}

export async function upsert(tx: Tx, haulType: HaulType, rows: StoredPlan[], actor: string) {
  const values = rows.map((r) => ({
    month: `${r.month}-01`,
    haulType,
    planTon: r.planTon,
    reportedTon: r.reportedTon,
    updatedBy: actor,
  }))
  await tx`
    INSERT INTO haul_plan ${tx(values, 'month', 'haulType', 'planTon', 'reportedTon', 'updatedBy')}
    ON CONFLICT (month, haul_type) DO UPDATE SET plan_ton = excluded.plan_ton,
      reported_ton = excluded.reported_ton, updated_by = excluded.updated_by, updated_at = now()`
}

export async function audit(tx: Tx, actor: string, haulType: HaulType, data: Record<string, unknown>) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'haul_plan_import', 'haul_plan', ${haulType}, ${tx.json(data as never)})`
}
