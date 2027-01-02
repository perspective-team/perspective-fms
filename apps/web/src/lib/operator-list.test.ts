import { describe, expect, it } from 'vitest'
import { filterSortOperators } from './operator-list'

const rows = [
  {
    id: 'OPR-1',
    name: 'Budi',
    employeeNo: null,
    units: null,
    crew: 'A',
    role: 'operator',
    photoUpdatedAt: null,
    updatedAt: null,
  },
  {
    id: 'OPR-4',
    name: 'Agus',
    employeeNo: '77123',
    units: 'DT-101, DT-102',
    crew: 'B',
    role: 'operator',
    photoUpdatedAt: '2026-11-13T01:00:00Z',
    updatedAt: '2026-11-13T01:00:00Z',
  },
  {
    id: 'OPR-2',
    name: 'Citra',
    employeeNo: null,
    units: null,
    crew: 'A',
    role: 'checker',
    photoUpdatedAt: null,
    updatedAt: '2026-11-14T01:00:00Z',
  },
  {
    id: 'OPR-3',
    name: 'Dedi',
    employeeNo: null,
    units: null,
    crew: 'A',
    role: 'operator',
    photoUpdatedAt: null,
    updatedAt: null,
  },
]
const all = { crew: 'all', role: 'all', photo: 'all' } as const
const names = (r: { name: string }[]) => r.map((o) => o.name)

describe('filterSortOperators', () => {
  it('urut nama A-Z dan Z-A', () => {
    expect(names(filterSortOperators(rows, '', all, 'name_asc'))).toEqual(['Agus', 'Budi', 'Citra', 'Dedi'])
    expect(names(filterSortOperators(rows, '', all, 'name_desc'))).toEqual(['Dedi', 'Citra', 'Budi', 'Agus'])
  })

  it('terakhir diubah di atas, yang belum pernah diubah di bawah urut nama', () => {
    expect(names(filterSortOperators(rows, '', all, 'updated_desc'))).toEqual([
      'Citra',
      'Agus',
      'Budi',
      'Dedi',
    ])
  })

  it('filter crew, peran, dan foto digabung', () => {
    expect(names(filterSortOperators(rows, '', { ...all, crew: 'A', role: 'operator' }, 'name_asc'))).toEqual(
      ['Budi', 'Dedi'],
    )
    expect(names(filterSortOperators(rows, '', { ...all, photo: 'with' }, 'name_asc'))).toEqual(['Agus'])
    expect(names(filterSortOperators(rows, '', { ...all, photo: 'without' }, 'name_asc'))).toEqual([
      'Budi',
      'Citra',
      'Dedi',
    ])
  })

  it('pencarian NIK, unit, dan crew digabung dengan filter', () => {
    const find = (q: string, f = {}) => names(filterSortOperators(rows, q, { ...all, ...f }, 'name_asc'))
    expect(find('77123')).toEqual(['Agus'])
    expect(find('dt-102')).toEqual(['Agus'])
    expect(find('crew a ded')).toEqual(['Dedi'])
    expect(find('77123', { crew: 'A' })).toEqual([])
  })

  it('tidak mengubah array asal', () => {
    const copy = [...rows]
    filterSortOperators(rows, '', all, 'name_desc')
    expect(rows).toEqual(copy)
  })
})
