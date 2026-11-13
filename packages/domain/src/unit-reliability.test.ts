import { describe, expect, it } from 'vitest'
import { unitReliability } from './unit-reliability'

describe('unitReliability', () => {
  it('satu breakdown selesai', () => {
    expect(unitReliability(18000, [{ reportedAt: 0, resolvedAt: 5_400_000 }])).toEqual({
      count: 1,
      mtbfH: 5,
      mttrH: 1.5,
    })
  })

  it('yang belum selesai ikut MTBF, tidak ikut MTTR', () => {
    const r = unitReliability(36000, [
      { reportedAt: 0, resolvedAt: 3_600_000 },
      { reportedAt: 10_000_000, resolvedAt: null },
    ])
    expect(r).toEqual({ count: 2, mtbfH: 5, mttrH: 1 })
  })

  it('tanpa breakdown', () => {
    expect(unitReliability(36000, [])).toEqual({ count: 0, mtbfH: null, mttrH: null })
  })

  it('semua masih terbuka', () => {
    const r = unitReliability(36000, [{ reportedAt: 0, resolvedAt: null }])
    expect(r.mtbfH).toBe(10)
    expect(r.mttrH).toBeNull()
  })

  it('jam kerja 0', () => {
    const r = unitReliability(0, [{ reportedAt: 0, resolvedAt: 60_000 }])
    expect(r.mtbfH).toBe(0)
    expect(Number.isNaN(r.mtbfH)).toBe(false)
  })

  it('jam selesai lebih awal dari lapor (data rusak)', () => {
    expect(unitReliability(3600, [{ reportedAt: 100, resolvedAt: 50 }]).mttrH).toBe(0)
  })
})
