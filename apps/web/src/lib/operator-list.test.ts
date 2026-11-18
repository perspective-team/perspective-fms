import { describe, expect, it } from 'vitest'
import { filterSortOperators } from './operator-list'

const rows = [
  { name: 'Budi', crew: 'A', role: 'operator', photoUpdatedAt: null, updatedAt: null },
  {
    name: 'Agus',
    crew: 'B',
    role: 'operator',
    photoUpdatedAt: '2026-11-13T01:00:00Z',
    updatedAt: '2026-11-13T01:00:00Z',
  },
  { name: 'Citra', crew: 'A', role: 'checker', photoUpdatedAt: null, updatedAt: '2026-11-14T01:00:00Z' },
  { name: 'Dedi', crew: 'A', role: 'operator', photoUpdatedAt: null, updatedAt: null },
]
const all = { crew: 'all', role: 'all', photo: 'all' } as const
const names = (r: { name: string }[]) => r.map((o) => o.name)

describe('filterSortOperators', () => {
  it('urut nama A-Z dan Z-A', () => {
    expect(names(filterSortOperators(rows, all, 'name_asc'))).toEqual(['Agus', 'Budi', 'Citra', 'Dedi'])
    expect(names(filterSortOperators(rows, all, 'name_desc'))).toEqual(['Dedi', 'Citra', 'Budi', 'Agus'])
  })

  it('terakhir diubah di atas, yang belum pernah diubah di bawah urut nama', () => {
    expect(names(filterSortOperators(rows, all, 'updated_desc'))).toEqual(['Citra', 'Agus', 'Budi', 'Dedi'])
  })

  it('filter crew, peran, dan foto digabung', () => {
    expect(names(filterSortOperators(rows, { ...all, crew: 'A', role: 'operator' }, 'name_asc'))).toEqual([
      'Budi',
      'Dedi',
    ])
    expect(names(filterSortOperators(rows, { ...all, photo: 'with' }, 'name_asc'))).toEqual(['Agus'])
    expect(names(filterSortOperators(rows, { ...all, photo: 'without' }, 'name_asc'))).toEqual([
      'Budi',
      'Citra',
      'Dedi',
    ])
  })

  it('tidak mengubah array asal', () => {
    const copy = [...rows]
    filterSortOperators(rows, all, 'name_desc')
    expect(rows).toEqual(copy)
  })
})
