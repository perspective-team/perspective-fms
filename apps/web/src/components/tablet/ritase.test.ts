import { describe, expect, it } from 'vitest'
import { afterTrip, type Ritase, type TripEvent } from './ritase'

const me = { unitId: 'DT-101', operatorId: 'OPR-1' }
const cur: Ritase = {
  operatorDay: 18,
  operatorShift: 18,
  unitDay: 18,
  shiftDate: '2020-03-02',
  shiftCode: 'DS',
  resetAt: '2020-03-02T10:00:00.000Z',
}
const ev = (o: Partial<TripEvent> = {}): TripEvent => ({
  unitId: 'DT-101',
  status: 'valid',
  operatorId: 'OPR-1',
  shiftDate: '2020-03-02',
  shiftCode: 'DS',
  operatorRit: 19,
  operatorDayRit: 19,
  unitDayRit: 19,
  ...o,
})

describe('afterTrip', () => {
  it('ritase sendiri: tiga angka ikut event', () => {
    expect(afterTrip(cur, ev(), me)).toEqual({
      rit: { ...cur, operatorDay: 19, operatorShift: 19, unitDay: 19 },
      mine: true,
    })
  })

  it('ritase pertama shift 2 tanpa login ulang: sehari lanjut, shift mulai dari 1', () => {
    const r = afterTrip(cur, ev({ shiftCode: 'NS', operatorRit: 1 }), me)
    expect(r?.rit).toMatchObject({ operatorDay: 19, operatorShift: 1, shiftCode: 'NS' })
  })

  it('ritase telat dari hari produksi kemarin tidak mengubah apa pun', () => {
    expect(afterTrip(cur, ev({ shiftDate: '2020-03-01', shiftCode: 'NS' }), me)).toBeNull()
  })

  it('ritase telat dari shift 1 selagi shift 2 tampil: cuma total sehari yang naik', () => {
    const night: Ritase = { ...cur, shiftCode: 'NS', operatorDay: 20, operatorShift: 2, unitDay: 20 }
    const r = afterTrip(night, ev({ operatorDayRit: 21, unitDayRit: 21 }), me)
    expect(r?.rit).toMatchObject({ operatorDay: 21, operatorShift: 2, unitDay: 21, shiftCode: 'NS' })
  })

  it('ritase operator lain di unit ini: cuma total unit, dan bukan untuk diumumkan', () => {
    const other = { operatorId: 'OPR-2', operatorRit: 5, operatorDayRit: 5, unitDayRit: 24 }
    expect(afterTrip(cur, ev(other), me)).toEqual({ rit: { ...cur, unitDay: 24 }, mine: false })
    // hari baru: angka sendiri belum diketahui, tunggu state dimuat ulang
    expect(afterTrip(cur, ev({ ...other, shiftDate: '2020-03-03' }), me)).toBeNull()
  })

  it('unit lain, ritase tidak valid, atau state belum ada: diabaikan', () => {
    expect(afterTrip(cur, ev({ unitId: 'DT-102' }), me)).toBeNull()
    expect(afterTrip(cur, ev({ status: 'suspect' }), me)).toBeNull()
    expect(afterTrip(null, ev(), me)).toBeNull()
  })
})
