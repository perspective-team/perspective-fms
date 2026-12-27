import { describe, expect, it } from 'vitest'
import { changeText, loginRows, type Trip, timeInShift, unitRows, volumeText } from './cutover'

const trip = (p: Partial<Trip>): Trip => ({
  id: 1,
  unitId: 'DT-101',
  operatorId: 'A',
  operatorName: 'Andi',
  dumpEndAt: '2026-12-25T01:00:00.000Z',
  payload: 40,
  materialCode: 'OB',
  materialName: 'Overburden',
  materialUnit: 'BCM',
  loadGeofenceId: null,
  loadName: null,
  dumpGeofenceId: null,
  dumpName: null,
  status: 'valid',
  suspectReason: null,
  ...p,
})
const session = (id: number, operatorId: string, loginAt: string, logoutAt: string | null = null) => ({
  id,
  unitId: 'DT-101',
  operatorId,
  operatorName: operatorId,
  loginAt,
  logoutAt,
  hmLogin: null,
  hmLogout: null,
})

describe('loginRows', () => {
  it('ritase masuk ke login operatornya, dua login terpisah, total sama dengan ritase shift', () => {
    const trips = [
      trip({ id: 1, dumpEndAt: '2026-12-25T00:30:00.000Z' }),
      trip({ id: 2, dumpEndAt: '2026-12-25T05:00:00.000Z', status: 'manual' }),
      trip({ id: 3, operatorId: 'B', operatorName: 'Budi', dumpEndAt: '2026-12-25T03:00:00.000Z' }),
      trip({ id: 4, operatorId: 'C', operatorName: 'Cici' }),
      trip({ id: 5, status: 'suspect' }),
    ]
    const rows = loginRows({
      trips,
      sessions: [
        session(11, 'A', '2026-12-24T22:00:00.000Z', '2026-12-25T02:00:00.000Z'),
        session(12, 'B', '2026-12-25T02:00:00.000Z', '2026-12-25T04:00:00.000Z'),
        session(13, 'A', '2026-12-25T04:00:00.000Z'),
      ],
    })
    expect(rows.map((r) => [r.key, r.ritase])).toEqual([
      ['11', 1],
      ['12', 1],
      ['13', 1],
      ['x:DT-101:C', 1],
    ])
    expect(rows.reduce((a, r) => a + r.ritase, 0)).toBe(trips.filter((t) => t.status !== 'suspect').length)
  })
})

describe('unitRows dan volumeText', () => {
  it('ritase perlu dicek tidak dihitung, satuan beda tidak dijumlahkan', () => {
    const trips = [trip({}), trip({ payload: 60, materialUnit: 'TON' }), trip({ status: 'suspect' })]
    const units = [{ unitId: 'DT-101', cls: 'dump_truck', fuelL: 0, operatingS: 0, idleS: 0, breakdownS: 0 }]
    expect(unitRows({ units, trips })[0]).toMatchObject({ ritase: 2, suspect: 1 })
    expect(volumeText(trips)).toBe('40,0 BCM + 60,0 ton')
  })
})

describe('timeInShift', () => {
  // WITA: 06.00 sampai 18.00, dan 18.00 sampai 06.00
  const ds = { start: '2026-12-24T22:00:00.000Z', end: '2026-12-25T10:00:00.000Z' }
  const ns = { start: '2026-12-25T10:00:00.000Z', end: '2026-12-25T22:00:00.000Z' }
  it('shift malam lewat tengah malam, di luar shift null', () => {
    expect(timeInShift(ds, '06:00')?.toISOString()).toBe(ds.start)
    expect(timeInShift(ds, '18:00', true)?.toISOString()).toBe(ds.end)
    expect(timeInShift(ds, '19:00')).toBeNull()
    expect(timeInShift(ns, '01:30')?.toISOString()).toBe('2026-12-25T17:30:00.000Z')
    expect(timeInShift(ns, '12:00')).toBeNull()
    expect(timeInShift(ds, '06:00', true)).toBeNull()
    expect(timeInShift(ds, 'x')).toBeNull()
  })
})

describe('changeText', () => {
  const names = new Map([['OPR-1', 'Andi']])
  it('cuma yang berubah, id jadi nama', () => {
    expect(
      changeText(
        {
          action: 'cutover_cycle_edit',
          data: { from: { payload: 40, operatorId: null }, to: { payload: 35.5, operatorId: 'OPR-1' } },
        },
        names,
      ),
    ).toEqual({ from: 'Operator -, Payload 40,0', to: 'Operator Andi, Payload 35,5' })
  })
  it('tutup shift tanpa nilai', () => {
    expect(changeText({ action: 'cutover_close', data: {} }, names)).toEqual({ from: '-', to: '-' })
  })
})
