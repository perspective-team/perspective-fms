import { describe, expect, it } from 'vitest'
import {
  allowedTabs,
  HISTORY_RANGE,
  nextStopStart,
  orderUnits,
  pickPeriod,
  pickTab,
  statusBox,
  stopLabel,
  stopReason,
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

  it('saringan diam saat operasi', () => {
    const rows = [
      row({ id: 'DT-1', cls: 'dump_truck', stopped: true }),
      row({ id: 'DT-2', cls: 'dump_truck' }),
    ]
    expect(orderUnits(rows, { ...NONE, stopped: true }, { key: 'id', dir: 'asc' })).toEqual(['DT-1'])
    expect(orderUnits(rows, NONE, { key: 'id', dir: 'asc' })).toEqual(['DT-1', 'DT-2'])
  })
})

describe('stopReason', () => {
  it('bergerak atau tanpa speed: bukan diam', () => {
    expect(stopReason({ st: 'operating', spd: 12, act: 'hauling' })).toBeNull()
    expect(stopReason({ st: 'operating', spd: null, act: 'loading' })).toBeNull()
  })

  it('Standby, Breakdown, Offline tidak dihitung', () => {
    expect(stopReason({ st: 'standby', spd: 0, act: 'idle' })).toBeNull()
    expect(stopReason({ st: 'breakdown', spd: 0, act: null })).toBeNull()
    expect(stopReason({ st: 'offline', spd: 0, act: null })).toBeNull()
  })

  it('aktivitas diam jadi alasannya', () => {
    expect(stopReason({ st: 'operating', spd: 0, act: 'loading' })).toBe('loading')
    expect(stopReason({ st: 'operating', spd: 0, act: 'queue_load' })).toBe('queue_load')
    expect(stopReason({ st: 'operating', spd: 0, act: 'dumping' })).toBe('dumping')
    expect(stopReason({ st: 'operating', spd: 0, act: 'queue_dump' })).toBe('queue_dump')
  })

  it('delay selalu delay, apa pun aktivitasnya', () => {
    expect(stopReason({ st: 'delay', spd: 0, act: 'hauling' })).toBe('delay')
  })

  it('jalan tapi speed 0 atau tanpa aktivitas: tanpa alasan', () => {
    expect(stopReason({ st: 'operating', spd: 0, act: 'hauling' })).toBe('unknown')
    expect(stopReason({ st: 'operating', spd: 0, act: 'idle' })).toBe('unknown')
    expect(stopReason({ st: 'operating', spd: 0, act: null })).toBe('unknown')
    expect(stopLabel('unknown')).toBe('Diam tanpa alasan')
    expect(stopLabel('delay')).toBeNull()
    expect(stopLabel('queue_load')).toBe('Queue loading')
  })
})

describe('nextStopStart', () => {
  const now = Date.parse('2026-11-13T02:00:00Z')
  it('bergerak: dihapus', () => {
    expect(nextStopStart(now - 5000, null, now)).toBeUndefined()
  })
  it('masih diam: awal tetap walau alasan berganti', () => {
    expect(nextStopStart(now - 60_000, 'loading', now)).toBe(now - 60_000)
  })
  it('data pertama: since untuk alasan pasti diam, now untuk tanpa alasan', () => {
    expect(nextStopStart(undefined, 'queue_load', now, '2026-11-13T01:50:00Z')).toBe(now - 600_000)
    expect(nextStopStart(undefined, 'unknown', now, '2026-11-13T01:50:00Z')).toBe(now)
    expect(nextStopStart(undefined, 'delay', now)).toBe(now)
    expect(nextStopStart(undefined, 'delay', now, '2026-11-13T03:00:00Z')).toBe(now)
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
