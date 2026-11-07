import { describe, expect, it } from 'vitest'
import { searchOperators } from './operator-search'

const list = [
  { id: 'OPR-1001', name: 'Agus Setiawan' },
  { id: 'OPR-1002', name: 'Rahmat Hidayat' },
  { id: 'OPR-1003', name: 'Dedi Kurniawan' },
]

describe('searchOperators', () => {
  it('cocok nama dan banyak kata', () => {
    expect(searchOperators(list, 'ag').map((o) => o.id)).toEqual(['OPR-1001'])
    expect(searchOperators(list, ' AGUS  set').map((o) => o.id)).toEqual(['OPR-1001'])
    expect(searchOperators(list, 'dedi kurn').map((o) => o.id)).toEqual(['OPR-1003'])
  })

  it('NIK tidak dicari (daftar tablet sebelum login tanpa NIK)', () => {
    expect(searchOperators(list, 'BKA-1928')).toEqual([])
  })

  it('kurang dari 2 huruf: kosong', () => {
    expect(searchOperators(list, 'a')).toEqual([])
    expect(searchOperators(list, '   ')).toEqual([])
  })

  it('dibatasi max (default 6)', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `Budi ${i}` }))
    expect(searchOperators(many, 'budi')).toHaveLength(6)
    expect(searchOperators(many, 'budi', 3)).toHaveLength(3)
  })
})
