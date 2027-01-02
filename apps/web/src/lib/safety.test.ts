import { describe, expect, it } from 'vitest'
import { filterEvents, filterOperators, type SafetyFilter } from './safety'

const all: SafetyFilter = { sev: 'all', follow: 'all', unit: 'all', q: '' }
const ev = (unitId: string, operatorName: string | null, severity: 'minor' | 'critical', status: string) => ({
  unitId,
  operatorName,
  severity,
  status,
  locationLabel: 'Jalan utama KM 2',
})
const events = [
  ev('DT-101', 'Budi', 'minor', 'new'),
  ev('DT-102', 'Agus', 'critical', 'acknowledged'),
  ev('DT-101', null, 'critical', 'closed'),
]
const units = (f: Partial<SafetyFilter>) => filterEvents(events, { ...all, ...f }).map((e) => e.unitId)

describe('filter Safety', () => {
  it('belum ditindak = baru + diterima, digabung dengan tingkat, unit, dan kotak cari', () => {
    expect(units({})).toHaveLength(3)
    expect(units({ follow: 'open' })).toEqual(['DT-101', 'DT-102'])
    expect(units({ follow: 'open', sev: 'critical' })).toEqual(['DT-102'])
    expect(units({ unit: 'DT-101', sev: 'critical' })).toEqual(['DT-101'])
    expect(units({ q: 'km 2 agus' })).toEqual(['DT-102'])
  })

  it('operator cocok lewat nama, crew, atau unit di kejadian miliknya', () => {
    const ops = [
      { name: 'Budi', crew: 'A' },
      { name: 'Agus', crew: 'B' },
      { name: 'Citra', crew: 'B' },
    ]
    const find = (q: string) => filterOperators(ops, events, q).map((o) => o.name)
    expect(find('')).toHaveLength(3)
    expect(find('dt-102')).toEqual(['Agus'])
    expect(find('crew citra')).toEqual(['Citra'])
  })
})
