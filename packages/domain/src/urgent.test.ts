import { describe, expect, it } from 'vitest'
import { parseUrgentTarget, urgentProgressPct, urgentTargetMet } from './urgent'

describe('target request material', () => {
  it('parse: cuma rit/volume dengan nilai positif', () => {
    expect(parseUrgentTarget({ unit: 'rit', value: 40 })).toEqual({ unit: 'rit', value: 40 })
    expect(parseUrgentTarget({ unit: 'volume', value: '1200.5' })).toEqual({ unit: 'volume', value: 1200.5 })
    expect(parseUrgentTarget({ unit: 'ton', value: 10 })).toBeNull()
    expect(parseUrgentTarget({ unit: 'rit', value: 0 })).toBeNull()
    expect(parseUrgentTarget(null)).toBeNull()
    expect(parseUrgentTarget('40')).toBeNull()
  })

  it('tercapai: rit pas di target, volume dengan toleransi pembulatan', () => {
    expect(urgentTargetMet({ unit: 'rit', value: 3 }, { rit: 2, volume: 999 })).toBe(false)
    expect(urgentTargetMet({ unit: 'rit', value: 3 }, { rit: 3, volume: 0 })).toBe(true)
    expect(urgentTargetMet({ unit: 'volume', value: 100 }, { rit: 9, volume: 99.996 })).toBe(true)
    expect(urgentTargetMet({ unit: 'volume', value: 100 }, { rit: 9, volume: 99.9 })).toBe(false)
  })

  it('persen: 99 sebelum tercapai walau dekat, 100 cuma kalau tercapai', () => {
    expect(urgentProgressPct({ unit: 'rit', value: 40 }, { rit: 10, volume: 0 })).toBe(25)
    expect(urgentProgressPct({ unit: 'volume', value: 100 }, { rit: 0, volume: 99.9 })).toBe(99)
    expect(urgentProgressPct({ unit: 'rit', value: 40 }, { rit: 41, volume: 0 })).toBe(100)
  })
})
