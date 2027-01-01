import 'server-only'
import { siteDate } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { z } from 'zod'
import { roleLabel } from '@/components/master/master-fields'
import { tr } from '@/lib/i18n'
import { filterSortOperators, OPERATOR_SORTS, PHOTO_FILTERS } from '@/lib/operator-list'
import { buildWorkbook, FMT } from '../reports/excel'
import { siteNow } from '../units/units.controller'
import { list } from './operators.service'

/** Pencarian, filter, dan urutan halaman Operator. */
export const operatorExportQuery = z.object({
  q: z.string().trim().max(100).default(''),
  crew: z.string().max(20).default('all'),
  role: z.string().max(40).default('all'),
  photo: z.enum(PHOTO_FILTERS).default('all'),
  sort: z.enum(OPERATOR_SORTS).default('name_asc'),
})

/** Excel daftar operator, baris dan urutannya sama dengan layar. */
export async function exportOperators({ q, sort, ...filter }: z.infer<typeof operatorExportQuery>) {
  const today = siteDate(await siteNow())
  const rows = filterSortOperators(await list(), q, filter, sort).map((o) => ({
    id: o.id,
    name: o.name,
    employeeNo: o.employeeNo,
    crew: o.crew,
    role: roleLabel(o.role),
    title: o.title,
    units: o.units,
    active: o.isActive ? tr('Aktif') : tr('Nonaktif'),
    updatedAt: o.updatedAt ? new Date(o.updatedAt) : null,
  }))
  const file = await buildWorkbook(tr('Daftar operator'), today, loadSiteConfig().site.name, [
    {
      name: tr('Operator'),
      columns: [
        { header: 'ID', key: 'id', width: 12 },
        { header: tr('Nama'), key: 'name', width: 28 },
        { header: tr('NIK'), key: 'employeeNo', width: 16 },
        { header: 'Crew', key: 'crew', width: 8 },
        { header: tr('Peran'), key: 'role', width: 14 },
        { header: tr('Jabatan'), key: 'title', width: 22 },
        { header: 'Unit', key: 'units', width: 24 },
        { header: 'Status', key: 'active', width: 11 },
        { header: tr('Terakhir diubah'), key: 'updatedAt', numFmt: FMT.dt, width: 18 },
      ],
      rows,
    },
  ])
  return { file, filename: `operator-${today}.xlsx` }
}
