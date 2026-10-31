import { describe, expect, it } from 'vitest'
import {
  burnedLph,
  fuelRateLph,
  fuelRatio,
  isTamperSuspect,
  refuelDeviationPct,
  standardDeviationPct,
} from './fuel'
import { overspeedSeverity, safetyScore } from './overspeed'

describe('BBM', () => {
  it('rekonsiliasi SCN-03: isi 640 L, terbakar 520 L = 18,8%', () => {
    expect(refuelDeviationPct(640, 520)).toBeCloseTo(18.75, 2)
  })
  it('fuel ratio & rate', () => {
    expect(fuelRatio(468, 600)).toBeCloseTo(0.78)
    expect(fuelRatio(10, 0)).toBeNull()
    expect(fuelRateLph(26, 1800)).toBe(52)
    expect(standardDeviationPct(60, 52)).toBeCloseTo(15.38, 1)
  })
  it('flow meter diferensial & sensor janggal', () => {
    expect(burnedLph(115, 63)).toBe(52)
    expect(burnedLph(10, 12)).toBe(0)
    expect(isTamperSuspect(100, 99, true)).toBe(true)
    expect(isTamperSuspect(100, 55, true)).toBe(false)
    expect(isTamperSuspect(100, 99, false)).toBe(false)
  })
})

describe('overspeed', () => {
  it('tingkat', () => {
    expect(overspeedSeverity(48, 40)).toBe('minor')
    expect(overspeedSeverity(50, 40)).toBe('minor')
    expect(overspeedSeverity(52, 40)).toBe('major')
    expect(overspeedSeverity(61, 40)).toBe('critical')
  })
  it('skor safety per 100 jam kerja', () => {
    expect(safetyScore({ minor: 1, major: 1, critical: 0 }, 100)).toBe(89)
    expect(safetyScore({ minor: 0, major: 0, critical: 10 }, 100)).toBe(0)
    expect(safetyScore({ minor: 0, major: 0, critical: 0 }, 0)).toBeNull()
  })
})
