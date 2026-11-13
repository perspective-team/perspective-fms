/** Filter + urutan menu Operator. Murni supaya bisa dites tanpa React. */

export type OperatorSort = 'name_asc' | 'name_desc' | 'updated_desc'
export type PhotoFilter = 'all' | 'with' | 'without'
export type OperatorFilter = { crew: string; role: string; photo: PhotoFilter }

type Row = {
  name: string
  crew: string
  role: string
  photoUpdatedAt: string | null
  updatedAt: string | null
}

export function filterSortOperators<T extends Row>(rows: T[], f: OperatorFilter, sort: OperatorSort): T[] {
  const out = rows.filter(
    (o) =>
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
