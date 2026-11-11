import { INITIAL_SCHEDULE } from '@fms/domain'
import { describe, expect, it } from 'vitest'
import { resolveUnitPeriod, unitPeriodQuery } from './unit-period'

const iso = (d: Date) => d.toISOString()
const at = (s: string) => new Date(s)
const S = INITIAL_SCHEDULE

describe('resolveUnitPeriod', () => {
  it('shift dan today', () => {
    const now = at('2026-11-08T02:00:00Z')
    for (const k of ['shift', 'today'] as const) {
      const r = resolveUnitPeriod(k, now, S)
      expect(iso(r.from)).toBe('2026-11-07T22:00:00.000Z')
      expect(r.to).toEqual(now)
    }
  })

  it('kemarin = hari produksi sebelumnya', () => {
    const r = resolveUnitPeriod('yesterday', at('2026-11-08T02:00:00Z'), S)
    expect(iso(r.from)).toBe('2026-11-06T22:00:00.000Z')
    expect(iso(r.to)).toBe('2026-11-07T22:00:00.000Z')
    expect(r.key).toBe('yesterday')
    expect(r.label).toContain('Kemarin')
  })

  it('kemarin saat shift malam lewat tengah malam', () => {
    const r = resolveUnitPeriod('yesterday', at('2026-11-08T18:00:00Z'), S)
    expect(iso(r.from)).toBe('2026-11-06T22:00:00.000Z')
    expect(iso(r.to)).toBe('2026-11-07T22:00:00.000Z')
  })

  it('7d', () => {
    expect(iso(resolveUnitPeriod('7d', at('2026-11-08T02:00:00Z'), S).from)).toBe('2026-11-01T22:00:00.000Z')
  })

  it('periode rusak ditolak Zod', () => {
    expect(unitPeriodQuery.safeParse({ period: 'foo' }).success).toBe(false)
    expect(unitPeriodQuery.parse({}).period).toBe('shift')
  })
})
