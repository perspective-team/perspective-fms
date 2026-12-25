import 'server-only'
import { haulAchievement, shiftAt } from '@fms/domain'
import type { HaulType } from '@fms/shared'
import {
  HAUL_TYPE_LABEL,
  type HaulPlanImportRow,
  type HaulPlanPreview,
  type HaulPlanSaveResult,
  type HaulPlanYear,
  monthLabel,
} from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError } from '../../http'
import { FMT, type SheetSpec } from '../reports/excel'
import { siteNow } from '../units/units.controller'
import * as repo from './haul-plan.repository'
import type { SaveHaulPlanInput } from './haul-plan.schema'
import { readHaulPlanSheet } from './haul-plan-import'

/** Bulan produksi berjalan `YYYY-MM` (tanggal 1 jam 03:00 masih bulan sebelumnya). */
const currentMonth = async () => shiftAt(await siteNow()).shiftDate.slice(0, 7)

/** Plan 12 bulan satu tahun. Bulan tanpa plan tetap ada barisnya, isinya null. */
export async function planYear(haulType: HaulType, asked?: number): Promise<Omit<HaulPlanYear, 'canImport'>> {
  const thisYear = Number((await currentMonth()).slice(0, 4))
  const year = asked ?? thisYear
  const [stored, withPlan] = await Promise.all([repo.year(haulType, year), repo.years(haulType)])
  return {
    haulType,
    year,
    years: [...new Set([thisYear, year, ...withPlan])].sort((a, b) => b - a),
    months: Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, '0')}`
      return stored.find((s) => s.month === month) ?? { month, planTon: null, reportedTon: null }
    }),
  }
}

type Item = { month: string; planTon: number; reportedTon: number | null }

/** Bandingkan dengan yang tersimpan. Aktual kosong di Excel tidak menghapus aktual yang sudah ada. */
function compare(item: Item, old: repo.StoredPlan | undefined) {
  const reportedTon = item.reportedTon ?? old?.reportedTon ?? null
  const status = !old
    ? ('new' as const)
    : old.planTon === item.planTon && old.reportedTon === reportedTon
      ? ('same' as const)
      : ('changed' as const)
  return { status, next: { month: item.month, planTon: item.planTon, reportedTon } }
}

/** Pratinjau import: baca file dan bandingkan. Tidak menulis apa pun. */
export async function preview(haulType: HaulType, file: ArrayBuffer): Promise<HaulPlanPreview> {
  const sheet = await readHaulPlanSheet(file)
  if ('error' in sheet) throw new AppError(400, 'HAUL_PLAN_FILE', sheet.error)
  const stored = await repo.byMonths(
    haulType,
    sheet.rows.flatMap((r) => r.month ?? []),
  )
  const summary = { new: 0, changed: 0, same: 0, skip: 0, error: 0 }
  const rows = sheet.rows.map((r): HaulPlanImportRow => {
    const { month, planTon } = r
    const found = stored.find((s) => s.month === month)
    let status: HaulPlanImportRow['status'] = 'error'
    if (r.errors.length === 0 && month)
      status =
        planTon === null ? 'skip' : compare({ month, planTon, reportedTon: r.reportedTon }, found).status
    summary[status]++
    return {
      ...r,
      status,
      old: found ? { planTon: found.planTon, reportedTon: found.reportedTon } : null,
    }
  })
  const now = await currentMonth()
  const warnings = [...sheet.warnings]
  if (!rows.some((r) => r.month === now))
    warnings.push(
      tr('Bulan berjalan ({0}) tidak ada di file ini. Pastikan tahun dan filenya benar.', monthLabel(now)),
    )
  return { rows, warnings, summary }
}

/** Simpan semua bulan dalam satu transaksi. Bulan yang tidak dikirim tidak disentuh, nilai lama masuk audit_log. */
export async function save(input: SaveHaulPlanInput, actor: string): Promise<HaulPlanSaveResult> {
  return db().begin(async (tx) => {
    await repo.lock(tx)
    const stored = await repo.byMonths(
      input.haulType,
      input.items.map((i) => i.month),
      tx,
    )
    const all = input.items.map((i) => {
      const old = stored.find((s) => s.month === i.month)
      return { old, ...compare(i, old) }
    })
    const todo = all.filter((r) => r.status !== 'same')
    if (todo.length > 0) {
      await repo.upsert(
        tx,
        input.haulType,
        todo.map((r) => r.next),
        actor,
      )
      await repo.audit(tx, actor, input.haulType, {
        source: 'excel',
        months: todo.map((r) => ({
          ...r.next,
          old: r.old ? { planTon: r.old.planTon, reportedTon: r.old.reportedTon } : null,
        })),
      })
    }
    const created = todo.filter((r) => r.status === 'new').length
    return { created, updated: todo.length - created, same: all.length - todo.length }
  }) as Promise<HaulPlanSaveResult>
}

/** Lembar export: tabel yang sama dengan blok Plan bulanan di layar. */
export async function exportSheet(haulType: HaulType, asked?: number) {
  const d = await planYear(haulType, asked)
  const sheet: SheetSpec = {
    name: tr('Plan bulanan'),
    note: tr('Aktual dari Excel klien, bukan hitungan ritase FMS.'),
    columns: [
      { header: tr('Bulan'), key: 'month', width: 12 },
      { header: tr('Plan (ton)'), key: 'plan', numFmt: FMT.int, width: 14 },
      {
        header: tr('Aktual dari Excel klien (ton)'),
        key: 'reported',
        numFmt: FMT.int,
        width: 28,
        planKey: 'plan',
      },
      { header: tr('Capaian'), key: 'pct', numFmt: FMT.pct, width: 12 },
      { header: tr('Selisih (ton)'), key: 'diff', numFmt: FMT.int, width: 14 },
    ],
    rows: d.months.map((m) => ({
      month: monthLabel(m.month),
      plan: m.planTon,
      reported: m.reportedTon,
      ...haulAchievement(m.planTon, m.reportedTon),
    })),
  }
  return {
    title: tr('Plan vs aktual bulanan {0}', HAUL_TYPE_LABEL[haulType]),
    periodLabel: String(d.year),
    sheets: [sheet],
  }
}
