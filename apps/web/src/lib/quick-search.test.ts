import { describe, expect, it } from 'vitest'
import { normalize, type QuickItem, score, search } from './quick-search'

const unit = (id: string, model = 'HD785'): QuickItem => ({
  id: `unit:${id}`,
  group: 'unit',
  title: id,
  href: `/units/${id}`,
  keywords: ['Dump truck', model],
})

const items: QuickItem[] = [
  { id: 'menu:live', group: 'menu', title: 'Site Monitor', href: '/live' },
  { id: 'menu:units', group: 'menu', title: 'Unit', href: '/units' },
  unit('DT-103'),
  unit('DT-1030'),
  unit('DT-203'),
  unit('EX-01', 'PC2000'),
  {
    id: 'op:OP-01',
    group: 'operator',
    title: 'Budi Santoso',
    href: '/operators?q=OP-01',
    keywords: ['6401123', 'Crew A'],
  },
]

describe('normalize', () => {
  it('abaikan huruf besar, spasi, strip', () => {
    expect(normalize('DT-103')).toBe('dt103')
    expect(normalize(' dt 103 ')).toBe('dt103')
  })
})

describe('score', () => {
  it('dt103 dan dt-103 sama-sama cocok persis', () => {
    expect(score('dt103', unit('DT-103'))).toBe(0)
    expect(score('dt-103', unit('DT-103'))).toBe(0)
  })
  it('prefix judul, kata kunci, lalu tengah', () => {
    expect(score('dt-10', unit('DT-103'))).toBe(1)
    expect(score('dump', unit('DT-103'))).toBe(2)
    expect(score('103', unit('DT-103'))).toBe(3)
    expect(score('xyz', unit('DT-103'))).toBeNull()
  })
  it('semua kata wajib cocok', () => {
    expect(score('budi crew a', items[6] as QuickItem)).not.toBeNull()
    expect(score('budi joko', items[6] as QuickItem)).toBeNull()
  })
})

describe('search', () => {
  it('kosong: semua menu urutan asli', () => {
    const r = search('', items)
    expect(r).toHaveLength(1)
    expect(r[0]?.items.map((i) => i.title)).toEqual(['Site Monitor', 'Unit'])
  })
  it('cocok persis paling atas, grup berurutan', () => {
    const r = search('dt103', items)
    expect(r.map((g) => g.group)).toEqual(['unit'])
    expect(r[0]?.items.map((i) => i.title)).toEqual(['DT-103', 'DT-1030'])
  })
  it('dibatasi per grup', () => {
    expect(search('dt', items, 2)[0]?.items).toHaveLength(2)
  })
  it('cari NIK operator', () => {
    expect(search('6401123', items)[0]?.items[0]?.title).toBe('Budi Santoso')
  })
  it('tidak ada hasil', () => {
    expect(search('zzz', items)).toEqual([])
  })
})
