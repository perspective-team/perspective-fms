import { describe, expect, it } from 'vitest'
import { filterFleetTrucks, matchesText } from './fleet-search'

const trucks = [
  { id: 'HD-101', op: 'Budi Santoso' },
  { id: 'HD-102', op: null },
]
const fields = (t: (typeof trucks)[number]) => [t.id, t.op]

describe('matchesText', () => {
  it('kosong atau spasi saja: semua cocok', () => {
    expect(matchesText('', ['EX-01'])).toBe(true)
    expect(matchesText('   ', [null])).toBe(true)
  })
  it('tanpa beda huruf besar dan spasi dirapikan', () => {
    expect(matchesText('  ex-01 ', ['EX-01'])).toBe(true)
    expect(matchesText('budi  santoso', ['Budi Santoso'])).toBe(true)
  })
  it('spasi dan tanda hubung boleh beda', () => {
    expect(matchesText('dt103', ['DT-103'])).toBe(true)
    expect(matchesText('dt 103', ['DT-103'])).toBe(true)
    expect(matchesText('ex-01', ['EX 01'])).toBe(true)
    expect(matchesText('dt104', ['DT-103'])).toBe(false)
  })
  it('null dilewati, tidak cocok = false', () => {
    expect(matchesText('ob', [null, undefined, 'Batubara'])).toBe(false)
  })
})

describe('filterFleetTrucks', () => {
  it('fleet cocok: semua truk tampil', () => {
    expect(filterFleetTrucks('ex-01', ['F1', 'EX-01'], trucks, fields)).toEqual(trucks)
  })
  it('cuma truk cocok: truk itu saja', () => {
    expect(filterFleetTrucks('hd-102', ['F1', 'EX-01'], trucks, fields)).toEqual([trucks[1]])
    expect(filterFleetTrucks('budi', ['F1', 'EX-01'], trucks, fields)).toEqual([trucks[0]])
  })
  it('tidak ada yang cocok: null', () => {
    expect(filterFleetTrucks('dt-999', ['F1', 'EX-01'], trucks, fields)).toBeNull()
  })
  it('fleet cocok tanpa truk: kartu tetap tampil kosong', () => {
    expect(filterFleetTrucks('f1', ['F1'], [], fields)).toEqual([])
  })
  it('kata cari kosong: semua truk', () => {
    expect(filterFleetTrucks('', ['F1'], trucks, fields)).toEqual(trucks)
  })
})
