import 'server-only'
import type { HaulGroup } from '@fms/shared'
import type { HaulPlanDto, HaulPlanPreview } from '@/lib/haul-plan'
import { db } from '../../db'
import { AppError } from '../../http'
import { siteNow } from '../units/units.controller'
import { checkPlanRows, readPlanSheet } from './haul-plan-import'
import * as repo from './haul-plans.repository'
import type { ImportHaulPlansInput } from './haul-plans.schema'

export async function list(): Promise<HaulPlanDto[]> {
  return (await repo.list()).map((p) => ({ ...p, updatedAt: p.updatedAt.toISOString() }))
}

/** Baca file dan bandingkan dengan plan tersimpan. Tidak menulis apa pun. */
export async function preview(group: HaulGroup, file: ArrayBuffer): Promise<HaulPlanPreview> {
  const sheet = await readPlanSheet(file)
  if ('error' in sheet) throw new AppError(400, 'HAUL_PLAN_FILE', sheet.error)
  return { group, rows: checkPlanRows(group, sheet.rows, await repo.list()), skipped: sheet.skipped }
}

/** Simpan plan: bulan yang sama ditimpa. Plan lama yang tertimpa ikut dicatat di audit. */
export async function save(input: ImportHaulPlansInput, actor: string): Promise<{ saved: number }> {
  const at = await siteNow()
  const months = new Set(input.plans.map((p) => p.month))
  const before = (await repo.list())
    .filter((p) => p.group === input.group && months.has(p.month))
    .map(({ updatedAt: _a, updatedBy: _b, ...p }) => p)
  await db().begin(async (tx) => {
    await repo.save(
      tx,
      input.plans.map((p) => ({ ...p, group: input.group })),
      actor,
      at,
    )
    await repo.audit(tx, actor, input.group, { before, after: input.plans })
  })
  return { saved: input.plans.length }
}
