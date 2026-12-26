import 'server-only'
import { haulPlans, upsertHaulPlans } from '@fms/db'
import type { HaulGroup, HaulPlan } from '@fms/shared'
import { db, type Tx } from '../../db'

export const list = () => haulPlans(db())

export async function save(tx: Tx, plans: HaulPlan[], actor: string, at: Date) {
  await upsertHaulPlans(tx, plans, { actor, at })
}

export async function audit(tx: Tx, actor: string, group: HaulGroup, data: Record<string, unknown>) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'haul_plan_import', 'haul_plan', ${group}, ${tx.json(data as never)})`
}
