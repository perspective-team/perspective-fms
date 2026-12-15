import { describe, expect, it } from 'vitest'
import { trackQuery, trackWindow } from './track.schema'

const now = new Date('2026-11-09T04:00:00Z')
const iso = (d: Date) => d.toISOString()

describe('trackQuery + trackWindow', () => {
  it('hours lama tetap jalan dan menang atas period', () => {
    const w = trackWindow(trackQuery.parse({ hours: '1', period: 'shift' }), now)
    expect(iso(w.from)).toBe('2026-11-09T03:00:00.000Z')
    expect(w.to).toEqual(now)
    expect(trackQuery.safeParse({ hours: '48' }).success).toBe(false)
  })

  it('shift dan today lewat resolvePeriod, berakhir di now', () => {
    for (const period of ['shift', 'today']) {
      const w = trackWindow(trackQuery.parse({ period }), now)
      expect(w.to).toEqual(now)
      expect(w.from.getTime()).toBeLessThan(now.getTime())
    }
  })

  it('custom: fromAt/toAt wajib, akhir sesudah awal, maksimal 24 jam', () => {
    const ok = (fromAt?: string, toAt?: string) =>
      trackQuery.safeParse({ period: 'custom', fromAt, toAt }).success
    expect(ok('2026-11-08T04:00:00Z', '2026-11-09T04:00:00Z')).toBe(true) // 24 jam pas
    expect(ok('2026-11-08T03:59:00Z', '2026-11-09T04:00:00Z')).toBe(false)
    expect(ok('2026-11-09T04:00:00Z', '2026-11-09T03:00:00Z')).toBe(false)
    expect(ok('2026-11-09T03:00:00Z')).toBe(false)
    expect(ok()).toBe(false)
    // preset laporan panjang tidak boleh untuk jejak
    expect(trackQuery.safeParse({ period: '7d' }).success).toBe(false)

    const w = trackWindow(
      trackQuery.parse({ period: 'custom', fromAt: '2026-11-09T01:00:00Z', toAt: '2026-11-09T06:00:00Z' }),
      now,
    )
    expect(iso(w.from)).toBe('2026-11-09T01:00:00.000Z')
    expect(w.to).toEqual(now) // akhir dipotong ke now
  })
})
