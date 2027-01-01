/** Filter + urutan menu Operator, dipakai layar dan export Excel. Murni supaya bisa dites tanpa React. */
import { roleLabel } from '@/components/master/master-fields'
import { matchesQuery } from '@/lib/matches-query'

export const OPERATOR_SORTS = ['name_asc', 'name_desc', 'updated_desc'] as const
export const PHOTO_FILTERS = ['all', 'with', 'without'] as const
export type OperatorSort = (typeof OPERATOR_SORTS)[number]
export type PhotoFilter = (typeof PHOTO_FILTERS)[number]
export type OperatorFilter = { crew: string; role: string; photo: PhotoFilter }

type Row = {
  id: string
  name: string
  employeeNo: string | null
  units: string | null
  crew: string
  role: string
  photoUpdatedAt: string | null
  updatedAt: string | null
}

export function filterSortOperators<T extends Row>(
  rows: T[],
  q: string,
  f: OperatorFilter,
  sort: OperatorSort,
): T[] {
  const out = rows.filter(
    (o) =>
      matchesQuery(q, o.id, o.name, o.employeeNo, `crew ${o.crew}`, roleLabel(o.role), o.units) &&
      (f.crew === 'all' || o.crew === f.crew) &&
      (f.role === 'all' || o.role === f.role) &&
      (f.photo === 'all' || (f.photo === 'with') === (o.photoUpdatedAt !== null)),
  )
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, 'id')
  if (sort === 'name_asc') return out.sort(byName)
  if (sort === 'name_desc') return out.sort((a, b) => byName(b, a))
  // terbaru diubah di atas; yang belum pernah diubah di bawah, urut nama
  return out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || byName(a, b))
}
