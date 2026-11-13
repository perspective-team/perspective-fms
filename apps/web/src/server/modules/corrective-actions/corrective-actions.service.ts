import 'server-only'
import { type Improvement, improvement } from '@fms/domain'
import { tr, trData } from '@/lib/i18n'
import { Errors } from '../../http'
import { resolvePeriod } from '../reports/period'
import { problemHours, problemName } from '../reports/reports.repository'
import * as repo from './corrective-actions.repository'
import type { ActionCreateInput, ActionPatchInput, ActionStatus } from './corrective-actions.schema'

const H = 3_600_000

export type CorrectiveActionDto = {
  id: number
  problemKey: string
  problemLabel: string
  title: string
  description: string | null
  pic: string
  dueDate: string
  status: ActionStatus
  createdByName: string | null
  createdAt: string
  updatedAt: string
  doneAt: string | null
  /** jam kendala saat dibuat (periode Ringkasan saat itu) */
  baselineHours: number
  baselineWindowH: number
  /** jam kendala sejak tindakan dibuat sampai sekarang (atau sampai selesai) */
  afterHours: number
  afterWindowH: number
  improvement: Improvement
}

/** Label sama dengan batang pareto Ringkasan. */
const labelOf = (key: string, name: string) =>
  key.startsWith('bd:') ? tr('Breakdown: {0}', trData(name)) : trData(name)

async function toDto(r: repo.ActionRow, now: Date): Promise<CorrectiveActionDto> {
  // shortcut: satu query per tindakan, cukup untuk puluhan tindakan; agregasi satu query kalau daftarnya ratusan
  const end = r.doneAt ?? now
  const afterWindowH = Math.max(0, (end.getTime() - r.createdAt.getTime()) / H)
  const afterHours = afterWindowH > 0 ? await problemHours(r.problemKey, r.createdAt, end) : 0
  return {
    id: r.id,
    problemKey: r.problemKey,
    problemLabel: labelOf(r.problemKey, r.problemLabel),
    title: r.title,
    description: r.description,
    pic: r.pic,
    dueDate: r.dueDate,
    status: r.status,
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    doneAt: r.doneAt?.toISOString() ?? null,
    baselineHours: r.baselineHours,
    baselineWindowH: r.baselineWindowH,
    afterHours,
    afterWindowH,
    improvement: improvement(r.baselineHours, r.baselineWindowH, afterHours, afterWindowH),
  }
}

export async function list(now: Date): Promise<CorrectiveActionDto[]> {
  return Promise.all((await repo.list()).map((r) => toDto(r, now)))
}

const notFound = (id: number) => Errors.notFound(tr('Tindakan perbaikan #{0}', id))

export async function create(input: ActionCreateInput, userId: string, now: Date) {
  const name = await problemName(input.problemKey)
  if (!name)
    throw Errors.badRequest(tr('Kendala tidak dikenal. Muat ulang Ringkasan lalu pilih kendala dari pareto.'))
  const p = resolvePeriod(input, now)
  const id = await repo.insert({
    problemKey: input.problemKey,
    problemLabel: name,
    title: input.title,
    description: input.description || null,
    pic: input.pic,
    dueDate: input.dueDate,
    baselineHours: await problemHours(input.problemKey, p.from, p.to),
    // periode sangat pendek (awal shift) tetap > 0 supaya per 24 jam tidak dibagi nol
    baselineWindowH: Math.max(0.01, (p.to.getTime() - p.from.getTime()) / H),
    createdBy: userId,
    at: now,
  })
  const row = await repo.find(id)
  if (!row) throw notFound(id)
  return toDto(row, now)
}

export async function update(id: number, patch: ActionPatchInput, now: Date) {
  const cur = await repo.find(id)
  if (!cur) throw notFound(id)
  const status = patch.status ?? cur.status
  await repo.update(
    id,
    {
      title: patch.title ?? cur.title,
      description: patch.description === undefined ? cur.description : patch.description || null,
      pic: patch.pic ?? cur.pic,
      dueDate: patch.dueDate ?? cur.dueDate,
      status,
      // selesai: jam selesai tercatat sekali; dibuka lagi: dikosongkan
      doneAt: status === 'done' ? (cur.doneAt ?? now) : null,
    },
    now,
  )
  const row = await repo.find(id)
  if (!row) throw notFound(id)
  return toDto(row, now)
}
