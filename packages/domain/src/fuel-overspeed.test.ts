import { describe, expect, it } from 'vitest'
import {
  burnedLph,
  fuelLevelView,
  fuelRateLph,
  fuelRatio,
  isTamperSuspect,
  refuelDeviationPct,
  smoothFuelLevel,
  standardDeviationPct,
} from './fuel'
import { overspeedSeverity, safetyScore } from './overspeed'

describe('level tangki', () => {
  const T0 = Date.parse('2026-11-05T02:00:00Z')

  it('sampel pertama dipakai apa adanya, telat/duplikat diabaikan', () => {
    const s = smoothFuelLevel(null, 500, T0, 760)
    expect(s).toEqual({ l: 500, ts: T0 })
    expect(smoothFuelLevel(s, 600, T0, 760)).toBe(s)
    expect(smoothFuelLevel(s, 520, T0 - 5000, 760)).toBe(s)
  })

  it('goyangan +-2% teredam jadi jauh lebih kecil', () => {
    let s = smoothFuelLevel(null, 500, T0, 760)
    for (let i = 1; i <= 120; i++) s = smoothFuelLevel(s, 500 + (i % 2 ? 15 : -15), T0 + i * 1000, 760)
    expect(Math.abs(s.l - 500)).toBeLessThan(1)
  })

  it('isi ulang (lompat > 10% tangki) langsung terbaca', () => {
    const s = smoothFuelLevel({ l: 190, ts: T0 }, 720, T0 + 1000, 760)
    expect(s.l).toBe(720)
  })

  it('jeda panjang mendekati bacaan baru', () => {
    const s = smoothFuelLevel({ l: 500, ts: T0 }, 460, T0 + 600_000, 760)
    expect(s.l).toBeCloseTo(460, 1)
  })

  it('persen bulat dan liter ikut persen', () => {
    expect(fuelLevelView(471.3, 760)).toEqual({ pct: 62, liters: 471 })
    expect(fuelLevelView(-3, 760)).toEqual({ pct: 0, liters: 0 })
    expect(fuelLevelView(800, 760)).toEqual({ pct: 100, liters: 760 })
    expect(fuelLevelView(300, null)).toBeNull()
    expect(fuelLevelView(300, 0)).toBeNull()
  })
})

describe('Fuel', () => {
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
