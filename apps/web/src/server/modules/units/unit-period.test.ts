import { INITIAL_SCHEDULE } from '@fms/domain'
import { describe, expect, it } from 'vitest'
import { parseUnitPeriod, resolveUnitPeriod, unitPeriodQuery } from './unit-period'

const iso = (d: Date) => d.toISOString()
const at = (s: string) => new Date(s)
const S = INITIAL_SCHEDULE
const parse = (q: string) => parseUnitPeriod(new URLSearchParams(q))

describe('resolveUnitPeriod', () => {
  it('shift dan today', () => {
    const now = at('2026-11-08T02:00:00Z')
    for (const k of ['shift', 'today'] as const) {
      const r = resolveUnitPeriod({ period: k }, now, S)
      expect(iso(r.from)).toBe('2026-11-07T22:00:00.000Z')
      expect(r.to).toEqual(now)
      expect(r.key).toBe(k)
    }
  })

  it('kemarin (tautan lama) = hari produksi sebelumnya', () => {
    const r = resolveUnitPeriod(parse('period=yesterday'), at('2026-11-08T02:00:00Z'), S)
    expect(iso(r.from)).toBe('2026-11-06T22:00:00.000Z')
    expect(iso(r.to)).toBe('2026-11-07T22:00:00.000Z')
    expect(r.key).toBe('yesterday')
    expect(r.label).toContain('Kemarin')
  })

  it('kemarin saat shift malam lewat tengah malam', () => {
    const r = resolveUnitPeriod({ period: 'yesterday' }, at('2026-11-08T18:00:00Z'), S)
    expect(iso(r.from)).toBe('2026-11-06T22:00:00.000Z')
    expect(iso(r.to)).toBe('2026-11-07T22:00:00.000Z')
  })

  it('7d (tautan lama)', () => {
    expect(iso(resolveUnitPeriod(parse('period=7d'), at('2026-11-08T02:00:00Z'), S).from)).toBe(
      '2026-11-01T22:00:00.000Z',
    )
  })

  it('rentang tanggal + jam, akhir dipotong ke sekarang', () => {
    const now = at('2026-11-08T02:00:00Z')
    const r = resolveUnitPeriod(
      parse('period=custom&fromAt=2026-11-07T23:00:00.000Z&toAt=2026-11-08T05:00:00.000Z'),
      now,
      S,
    )
    expect(r.key).toBe('custom')
    expect(iso(r.from)).toBe('2026-11-07T23:00:00.000Z')
    expect(r.to).toEqual(now)
  })
})

describe('parseUnitPeriod', () => {
  it('tanpa period = shift, parameter lain diabaikan', () => {
    expect(parse('').period).toBe('shift')
    expect(parse('tab=riwayat').period).toBe('shift')
  })

  it('periode rusak dan rentang tidak sah ditolak Zod', () => {
    expect(unitPeriodQuery.safeParse({ period: 'foo' }).success).toBe(false)
    expect(() => parse('period=foo')).toThrow()
    // fromAt tanpa toAt, terbalik, lebih dari 92 hari
    expect(() => parse('period=custom&fromAt=2026-11-07T00:00:00Z')).toThrow()
    expect(() => parse('period=custom&fromAt=2026-11-07T02:00:00Z&toAt=2026-11-07T01:00:00Z')).toThrow()
    expect(() => parse('period=custom&fromAt=2026-01-01T00:00:00Z&toAt=2026-11-07T00:00:00Z')).toThrow()
  })
})
