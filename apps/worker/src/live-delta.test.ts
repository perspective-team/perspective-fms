import type { UnitLite } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { changedUnits } from './live-delta'

const unit = (p: Partial<UnitLite> = {}): UnitLite => ({
  id: 'ADT 101',
  lat: -2.5,
  lon: 128.1,
  spd: 0,
  hdg: 90,
  st: 'operating',
  rs: null,
  act: null,
  ld: false,
  fl: null,
  rit: 0,
  ...p,
})

describe('changedUnits', () => {
  it('kirim semua unit pertama kali, lalu cuma yang berubah', () => {
    const sent = new Map<string, UnitLite>()
    const a = unit()
    const b = unit({ id: 'EXC 01' })
    expect(changedUnits([a, b], sent)).toHaveLength(2)
    expect(changedUnits([a, b], sent)).toHaveLength(0)
    expect(changedUnits([a, { ...b, st: 'breakdown' }], sent).map((u) => u.id)).toEqual(['EXC 01'])
  })

  it('unit diam: noise GPS kecil tidak dikirim, geser jauh atau mulai jalan dikirim', () => {
    const sent = new Map<string, UnitLite>()
    changedUnits([unit()], sent)
    expect(changedUnits([unit({ lat: -2.50001, hdg: 200 })], sent)).toHaveLength(0)
    expect(changedUnits([unit({ lat: -2.5005 })], sent)).toHaveLength(1)
    const moving = changedUnits([unit({ lat: -2.5005, spd: 12 })], sent)
    expect(moving[0]?.spd).toBe(12)
  })

  it('posisi yang dikirim untuk unit diam tetap posisi lama (tidak bergeser pelan-pelan)', () => {
    const sent = new Map<string, UnitLite>()
    changedUnits([unit()], sent)
    const out = changedUnits([unit({ lat: -2.50001, rs: 'S06' })], sent)
    expect(out[0]?.lat).toBe(-2.5)
    expect(out[0]?.rs).toBe('S06')
  })
})
