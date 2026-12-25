import 'server-only'
import { canAccess, isReadOnlyRole } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { getRoleAccess } from '../../auth/access'
import { requireAccess } from '../../auth/guard'
import { AppError, Errors, ok, parseJson } from '../../http'
import { buildCsv } from '../reports/csv'
import { buildWorkbook } from '../reports/excel'
import { haulPlanQuery, haulTypeSchema, saveHaulPlanSchema } from './haul-plan.schema'
import * as service from './haul-plan.service'

/** Batas ukuran file import Excel (byte), sama dengan import fleet. */
const IMPORT_MAX_BYTES = 2 * 1024 * 1024

const query = (req: Request) => haulPlanQuery.parse(Object.fromEntries(new URL(req.url).searchParams))

/** GET plan 12 bulan. Hak baca sama dengan API Ringkasan. */
export async function yearController(req: Request) {
  const user = await requireAccess('overview', 'reports')
  const { type, year } = query(req)
  const canImport = !isReadOnlyRole(user.role) && canAccess(await getRoleAccess(), user.role, 'settings')
  return ok({ ...(await service.planYear(type, year)), canImport })
}

/** Pratinjau import Excel (multipart: `file`, `type`). Tidak menulis apa pun. */
export async function previewController(req: Request) {
  await requireAccess('settings')
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw Errors.badRequest(tr('Pilih file Excel dulu.'))
  if (file.size > IMPORT_MAX_BYTES) throw new AppError(413, 'HAUL_PLAN_TOO_BIG', tr('File lebih dari 2 MB.'))
  const type = haulTypeSchema.parse(form?.get('type'))
  return ok(await service.preview(type, await file.arrayBuffer()))
}

export async function saveController(req: Request) {
  const user = await requireAccess('settings')
  return ok(await service.save(await parseJson(req, saveHaulPlanSchema), user.userId))
}

/** GET export tabel plan bulanan (`format=xlsx|csv`), pola yang sama dengan Laporan. */
export async function exportController(req: Request) {
  await requireAccess('overview', 'reports')
  const { type, year, format } = query(req)
  const r = await service.exportSheet(type, year)
  const site = loadSiteConfig().site.name
  const xlsx = format === 'xlsx'
  return new NextResponse(
    xlsx
      ? new Uint8Array(await buildWorkbook(r.title, r.periodLabel, site, r.sheets))
      : buildCsv(r.title, r.periodLabel, site, r.sheets),
    {
      headers: {
        'Content-Type': xlsx
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="plan-bulanan-${type}-${r.periodLabel}.${format}"`,
        'Cache-Control': 'no-store',
      },
    },
  )
}
