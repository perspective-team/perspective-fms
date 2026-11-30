import { describe, expect, it } from 'vitest'
import { isHauler, isLoader, UNIT_CLASSES } from './domain-enums'

describe('kelas hauler & alat muat', () => {
  it('hauler = dump truck + ADT, alat muat = excavator + wheel loader', () => {
    expect(UNIT_CLASSES.filter(isHauler)).toEqual(['dump_truck', 'adt'])
    expect(UNIT_CLASSES.filter(isLoader)).toEqual(['excavator', 'wheel_loader'])
  })

  it('kosong atau tidak dikenal = bukan keduanya', () => {
    for (const v of [null, undefined, '', 'truck']) {
      expect(isHauler(v)).toBe(false)
      expect(isLoader(v)).toBe(false)
    }
  })
})
