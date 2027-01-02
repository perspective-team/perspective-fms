// Tes murni isi Excel Dispatch (tanpa DB): pencarian dan rumus sama dengan papan di layar.
import type { UnitLive } from '@fms/shared'
import { describe, expect, it, vi } from 'vitest'
import type { FleetCard } from '@/lib/fleet-setting'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => ({ db: () => ({}) }))

const { boardSheets, settingSheet } = await import('./dispatch-export')
type Input = Parameters<typeof boardSheets>[0]

const fleet = (id: string, over: object = {}) => ({
  id,
  name: `Fleet ${id}`,
  materialCode: 'OB',
  materialName: 'Overburden',
  materialUnit: 'BCM',
  isActive: true,
  loadName: `Front ${id}`,
  dumpName: 'Disposal',
  pitName: 'Pit Utara',
  haulKm: 2.5,
  calibration: { load_min: 3, cycle_time_min_no_queue: 12, truck_model: 'HD785' },
  ...over,
})
const truck = (id: string, fleetId: string | null) => ({
  id,
  modelId: 'HD785',
  fleetId,
  crewAName: 'Andi',
  crewBName: 'Bayu',
  session: null,
})
const order = (id: number, unitId: string, status: string) => ({
  id,
  unitId,
  kind: 'assign_fleet',
  fleetId: 'F2',
  status,
  createdAt: '2027-01-02T02:00:00.000Z',
  acknowledgedAt: status === 'sent' ? null : '2027-01-02T02:00:20.000Z',
  completedAt: null,
})
const input = (q: string) =>
  ({
    board: {
      // 10.00 WITA = shift siang, roster crew A
      now: '2027-01-02T02:00:00.000Z',
      fleets: [fleet('F2', { isActive: false }), fleet('F1')],
      trucks: [
        truck('DT-101', 'F1'),
        truck('DT-102', 'F1'),
        truck('DT-103', 'F1'),
        truck('DT-104', null),
        truck('DT-105', 'F2'),
      ],
      orders: [order(2, 'DT-101', 'sent'), order(1, 'DT-102', 'completed')],
    },
    units: [
      { id: 'DT-101', st: 'operating', act: 'hauling', ld: true, rit: 4, loggedIn: true, operatorId: 'OP-1' },
      { id: 'DT-102', st: 'operating', rit: 2 },
      { id: 'DT-103', st: 'breakdown', rit: 1 },
    ] as UnitLive[],
    kpi: [{ id: 'F1', volume: 300, ritase: 7, queueMin: 6.5 }],
    payloads: [{ modelId: 'HD785', materialCode: 'OB', payload: 40 }],
    names: new Map([['OP-1', 'Citra']]),
    q,
  }) as unknown as Input

describe('export papan dispatch', () => {
  it('fleet: aktif dulu, truk breakdown tidak dihitung di MF, fleet nonaktif tanpa angka', () => {
    const [f] = boardSheets(input(''))
    expect(f?.rows.map((r) => r.id)).toEqual(['F1', 'F2'])
    // 2 truk kerja x 3 menit / 12 menit
    expect(f?.rows[0]).toMatchObject({
      trucks: 3,
      out: 'DT-103',
      mf: 0.5,
      band: 'Kekurangan truk',
      queue: 6.5,
      volume: 300,
      ritase: 7,
      unit: 'BCM',
      active: 'Aktif',
    })
    expect(f?.rows[1]).toMatchObject({ mf: null, band: null, volume: null, active: 'Nonaktif' })
  })

  it('truk: operator login atau roster, produksi, perintah terbuka, lalu yang tanpa fleet', () => {
    const [, t] = boardSheets(input(''))
    expect(t?.rows.map((r) => r.id)).toEqual(['DT-101', 'DT-102', 'DT-103', 'DT-105', 'DT-104'])
    expect(t?.rows[0]).toMatchObject({
      operator: 'Citra',
      source: 'Login',
      activity: 'Travel load',
      load: 'Bermuatan',
      volume: 160,
      order: 'Terkirim',
    })
    expect(t?.rows[1]).toMatchObject({ operator: 'Andi', source: 'Terjadwal', order: null })
    expect(t?.rows[4]).toMatchObject({ fleet: 'Tanpa fleet', status: 'Offline', volume: null })
  })

  it('pencarian: truk yang cocok saja, perintah tetap semua', () => {
    const [f, t, o] = boardSheets(input('citra'))
    expect(f?.rows.map((r) => [r.id, r.trucks])).toEqual([['F1', 3]])
    expect(t?.rows.map((r) => r.id)).toEqual(['DT-101'])
    expect(o?.rows.map((r) => [r.unitId, r.state, r.response])).toEqual([
      ['DT-101', 'Terkirim', null],
      ['DT-102', 'Selesai', 20],
    ])
    expect(o?.rows[0]?.text).toContain('Fleet F2')
  })
})

it('export setting fleet: kode truk tidak ikut dicari, sama dengan layar', () => {
  const fleets = [
    { ...fleet('F1'), truckIds: ['DT-102', 'DT-103'], mfPlan: 1 },
    { ...fleet('F02', { isActive: false }), truckIds: [], mfPlan: 0 },
  ] as unknown as FleetCard[]
  const { kpi, payloads } = input('')
  const rows = (q: string) => settingSheet({ fleets, kpi, payloads, q }).rows
  expect(rows('02').map((r) => r.id)).toEqual(['F02'])
  expect(rows('')[0]).toMatchObject({
    loadMin: 3,
    count: 2,
    payload: 40,
    mf: 1,
    band: 'Seimbang',
    truckList: 'DT-102, DT-103',
    volume: 300,
  })
  expect(rows('')[1]).toMatchObject({ mf: null, band: null, volume: null })
})
