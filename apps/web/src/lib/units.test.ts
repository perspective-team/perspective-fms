import { describe, expect, it } from 'vitest'
import {
  allowedTabs,
  HISTORY_RANGE,
  orderUnits,
  pickPeriod,
  pickTab,
  statusBox,
  UNIT_TABS,
  type UnitFilters,
  type UnitListRow,
} from './units'

const row = (r: Partial<UnitListRow> & Pick<UnitListRow, 'id' | 'cls'>): UnitListRow => ({
  status: null,
  operatorName: null,
  fleetId: null,
  rit: null,
  volume: null,
  hm: null,
  fuelUsedL: null,
  ...r,
})

const ROWS: UnitListRow[] = [
  row({
    id: 'DT-101',
    cls: 'dump_truck',
    status: 'operating',
    operatorName: 'Budi Santoso',
    fleetId: 'F1',
    rit: 5,
    volume: 200,
    hm: 1200,
    fuelUsedL: 80,
  }),
  row({ id: 'DT-102', cls: 'dump_truck', status: 'maintenance', fleetId: 'F1', hm: 900 }),
  row({
    id: 'EX-01',
    cls: 'excavator',
    status: 'standby',
    operatorName: 'Andi',
    fleetId: 'F1',
    volume: 600,
    hm: 5000,
    fuelUsedL: 120,
  }),
  row({ id: 'DZ-01', cls: 'dozer', status: 'offline', fuelUsedL: 10 }),
]

const NONE: UnitFilters = { q: '', cls: 'all', fleet: null, box: null }
const ids = (
  f: Partial<UnitFilters>,
  key: Parameters<typeof orderUnits>[2]['key'],
  dir: 'asc' | 'desc' = 'asc',
) => orderUnits(ROWS, { ...NONE, ...f }, { key, dir })

describe('orderUnits', () => {
  it('id naik', () => {
    expect(ids({}, 'id')).toEqual(['DT-101', 'DT-102', 'DZ-01', 'EX-01'])
  })

  it('cari nama operator dan kode', () => {
    expect(ids({ q: 'budi' }, 'id')).toEqual(['DT-101'])
    expect(ids({ q: ' dt-10 ' }, 'id')).toEqual(['DT-101', 'DT-102'])
  })

  it('chip jenis', () => {
    expect(ids({ cls: 'hauler' }, 'id')).toEqual(['DT-101', 'DT-102'])
    expect(ids({ cls: 'excavator' }, 'id')).toEqual(['EX-01'])
    expect(ids({ cls: 'support' }, 'id')).toEqual(['DZ-01'])
  })

  it('kotak Breakdown memuat maintenance, offline tidak masuk kotak', () => {
    expect(ids({ box: 'breakdown' }, 'id')).toEqual(['DT-102'])
    expect(statusBox('offline')).toBeNull()
    expect(statusBox('maintenance')).toBe('breakdown')
  })

  it('fleet', () => {
    expect(ids({ fleet: 'F1' }, 'id')).toEqual(['DT-101', 'DT-102', 'EX-01'])
  })

  it('null selalu di akhir', () => {
    expect(ids({}, 'rit', 'desc')).toEqual(['DT-101', 'DT-102', 'DZ-01', 'EX-01'])
    expect(ids({}, 'volume', 'asc')).toEqual(['DT-101', 'EX-01', 'DT-102', 'DZ-01'])
    expect(ids({}, 'volume', 'desc')).toEqual(['EX-01', 'DT-101', 'DT-102', 'DZ-01'])
  })

  it('status ikut STATUS_ORDER', () => {
    expect(ids({}, 'status')).toEqual(['DT-101', 'EX-01', 'DT-102', 'DZ-01'])
  })
})

describe('tab dan periode dari URL', () => {
  it('allowedTabs, pickTab, pickPeriod, HISTORY_RANGE', () => {
    expect(allowedTabs(['live', 'units', 'alerts', 'maintenance', 'fuel', 'reports', 'master'])).toEqual([
      'fuel',
      'perawatan',
      'riwayat',
    ])
    expect(pickTab('kinerja', ['fuel', 'perawatan', 'riwayat'])).toBe('fuel')
    expect(pickTab(null, UNIT_TABS)).toBe('kinerja')
    expect(pickTab('apa', ['riwayat'])).toBe('riwayat')
    expect(pickTab('fuel', [])).toBeNull()
    expect(pickPeriod('yesterday')).toBe('yesterday')
    expect(pickPeriod('foo')).toBe('shift')
    expect(pickPeriod(null)).toBe('shift')
    expect(HISTORY_RANGE.yesterday).toEqual({ days: 1, offset: 1 })
    expect(HISTORY_RANGE['30d']).toEqual({ days: 30, offset: 0 })
  })
})
