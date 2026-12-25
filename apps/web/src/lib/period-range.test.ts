import { describe, expect, it } from 'vitest'
import { clampRange, defaultShortcuts, MAX_RANGE_MS, periodParams, rangeError } from './period-range'

const now = new Date('2026-12-15T05:00:00Z')
const h = (n: number) => new Date(now.getTime() + n * 3_600_000)

describe('rangeError', () => {
  it('needs both ends', () => {
    expect(rangeError(null, now, now)).toBe('Isi tanggal dan jam')
    expect(rangeError(h(-1), new Date(Number.NaN), now)).toBe('Isi tanggal dan jam')
  })
  it('rejects an end before or equal to the start', () => {
    expect(rangeError(h(-2), h(-3), now)).toBe('Waktu akhir harus sesudah waktu awal')
    expect(rangeError(h(-2), h(-2), now)).toBe('Waktu akhir harus sesudah waktu awal')
  })
  it('rejects a start in the future', () => {
    expect(rangeError(h(1), h(2), now)).toBe('Waktu awal tidak boleh di masa depan')
  })
  it('rejects a range longer than the limit, counted up to now', () => {
    expect(rangeError(new Date(now.getTime() - MAX_RANGE_MS - 60_000), now, now)).toBe(
      'Rentang maksimal 92 hari',
    )
    expect(rangeError(h(-13), h(-0.5), now, 12 * 3_600_000)).toBe('Rentang maksimal 12 jam')
    // akhir di masa depan dipotong ke sekarang, jadi 12 jam pas masih boleh
    expect(rangeError(h(-12), h(5), now, 12 * 3_600_000)).toBeNull()
  })
  it('accepts a normal range', () => {
    expect(rangeError(h(-24), h(-1), now)).toBeNull()
  })
})

describe('clampRange', () => {
  it('cuts the end at now', () => {
    expect(clampRange(h(-2), h(3), now).to).toEqual(now)
    expect(clampRange(h(-2), h(-1), now).to).toEqual(h(-1))
  })
})

describe('defaultShortcuts', () => {
  it('gives valid ranges that end no later than now', () => {
    const s = defaultShortcuts(now)
    expect(s.map((x) => x.key)).toEqual(['yesterday', '7d', '30d', 'mtd'])
    for (const x of s) {
      expect(x.from.getTime()).toBeLessThan(x.to.getTime())
      expect(x.to.getTime()).toBeLessThanOrEqual(now.getTime())
      expect(rangeError(x.from, x.to, now)).toBeNull()
    }
  })
})

describe('periodParams', () => {
  it('sends presets as period and ranges as ISO instants', () => {
    expect(periodParams({ preset: 'shift' })).toEqual({ period: 'shift' })
    expect(periodParams({ preset: 'day', date: '2026-12-14' })).toEqual({
      period: 'custom',
      from: '2026-12-14',
      to: '2026-12-14',
    })
    expect(periodParams({ preset: 'custom', from: h(-2), to: h(-1) })).toEqual({
      period: 'custom',
      fromAt: h(-2).toISOString(),
      toAt: h(-1).toISOString(),
    })
  })
})
