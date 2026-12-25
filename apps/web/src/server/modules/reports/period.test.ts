import { INITIAL_SCHEDULE, planShiftChange, type ShiftSchedule, setShiftSchedule } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { periodQuery, resolvePeriod } from './period'

// Fixture sama dengan packages/domain/src/shift-fixtures.ts (tidak diekspor paket).
const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const planA = planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, { ishomaWindowMin: 120 })
if (!planA.ok) throw new Error(planA.code)
const SA: ShiftSchedule = [...INITIAL_SCHEDULE, planA.version]

const iso = (d: Date) => d.toISOString()
const at = (s: string) => new Date(s)

afterEach(() => setShiftSchedule(INITIAL_SCHEDULE))

describe('resolvePeriod dengan jadwal berversi', () => {
  it('today mulai DS jadwal baru', () => {
    const p = resolvePeriod({ period: 'today' }, at('2026-11-08T02:00:00Z'), SA)
    expect(iso(p.from)).toBe('2026-11-07T23:00:00.000Z')
    expect(iso(p.to)).toBe('2026-11-08T02:00:00.000Z')
    expect(p.end && iso(p.end)).toBe('2026-11-08T23:00:00.000Z')
  })

  it('7d mulai hari produksi 6 hari sebelumnya (jadwal lama)', () => {
    expect(iso(resolvePeriod({ period: '7d' }, at('2026-11-08T02:00:00Z'), SA).from)).toBe(
      '2026-11-01T22:00:00.000Z',
    )
  })

  it('30d mulai hari produksi 29 hari sebelumnya', () => {
    expect(iso(resolvePeriod({ period: '30d' }, at('2026-11-08T02:00:00Z'), SA).from)).toBe(
      '2026-10-09T22:00:00.000Z',
    )
  })

  it('custom hari transisi 25 jam', () => {
    const p = resolvePeriod(
      { period: 'custom', from: '2026-11-07', to: '2026-11-07' },
      at('2026-11-10T00:00:00Z'),
      SA,
    )
    expect(iso(p.from)).toBe('2026-11-06T22:00:00.000Z')
    expect(iso(p.to)).toBe('2026-11-07T23:00:00.000Z')
  })

  it('custom hari sesudah transisi', () => {
    const p = resolvePeriod(
      { period: 'custom', from: '2026-11-08', to: '2026-11-08' },
      at('2026-11-10T00:00:00Z'),
      SA,
    )
    expect(iso(p.from)).toBe('2026-11-07T23:00:00.000Z')
    expect(iso(p.to)).toBe('2026-11-08T23:00:00.000Z')
  })

  it('custom dipotong di now', () => {
    const p = resolvePeriod(
      { period: 'custom', from: '2026-11-08', to: '2026-11-08' },
      at('2026-11-08T05:00:00Z'),
      SA,
    )
    expect(iso(p.to)).toBe('2026-11-08T05:00:00.000Z')
    expect(p.end && iso(p.end)).toBe('2026-11-08T23:00:00.000Z')
  })

  it('shift saat shift transisi', () => {
    const p = resolvePeriod({ period: 'shift' }, at('2026-11-07T12:00:00Z'), SA)
    expect(iso(p.from)).toBe('2026-11-07T10:00:00.000Z')
    expect(p.label).toContain('Shift Malam')
  })

  it('tanpa argumen jadwal memakai jadwal proses', () => {
    setShiftSchedule(SA)
    for (const q of [
      { period: 'today' as const },
      { period: '7d' as const },
      { period: 'custom' as const, from: '2026-11-07', to: '2026-11-08' },
    ]) {
      const now = at('2026-11-08T02:00:00Z')
      expect(resolvePeriod(q, now)).toEqual(resolvePeriod(q, now, SA))
    }
  })

  it('jadwal awal tetap 06.00 sampai 06.00', () => {
    const p = resolvePeriod(
      { period: 'custom', from: '2026-11-03', to: '2026-11-04' },
      at('2026-11-10T00:00:00Z'),
      INITIAL_SCHEDULE,
    )
    expect(iso(p.from)).toBe('2026-11-02T22:00:00.000Z')
    expect(iso(p.to)).toBe('2026-11-04T22:00:00.000Z')
  })

  it('custom maksimal 92 hari, tidak terbalik, to butuh from', () => {
    const ok = (from?: string, to?: string) => periodQuery.safeParse({ period: 'custom', from, to }).success
    expect(ok('2026-08-15', '2026-11-14')).toBe(true) // 92 hari
    expect(ok('2026-08-14', '2026-11-14')).toBe(false)
    expect(ok('1901-01-01', '2026-11-14')).toBe(false)
    expect(ok('2026-11-14', '2026-11-13')).toBe(false)
    expect(ok(undefined, '2026-11-14')).toBe(false)
    expect(ok('2026-11-14')).toBe(true)
    expect(periodQuery.safeParse({ period: '7d', from: '1901-01-01', to: '2026-11-14' }).success).toBe(true)
  })

  it('fromAt/toAt: wajib berdua, akhir sesudah awal, maksimal 92 hari, dipotong di now', () => {
    const ok = (fromAt?: string, toAt?: string) =>
      periodQuery.safeParse({ period: 'custom', fromAt, toAt }).success
    expect(ok('2026-11-08T22:00:00Z', '2026-11-09T22:00:00Z')).toBe(true)
    expect(ok('2026-11-09T22:00:00Z', '2026-11-08T22:00:00Z')).toBe(false)
    expect(ok('2026-11-09T22:00:00Z', '2026-11-09T22:00:00Z')).toBe(false)
    expect(ok('2026-08-01T00:00:00Z', '2026-11-09T00:00:00Z')).toBe(false)
    expect(ok('2026-11-08T22:00:00Z')).toBe(false)
    expect(ok(undefined, '2026-11-08T22:00:00Z')).toBe(false)
    expect(ok('bukan tanggal', '2026-11-08T22:00:00Z')).toBe(false)

    const now = new Date('2026-11-09T04:00:00Z')
    const p = resolvePeriod(
      periodQuery.parse({ period: 'custom', fromAt: '2026-11-08T22:00:00Z', toAt: '2026-11-09T22:00:00Z' }),
      now,
    )
    expect(p.preset).toBe('custom')
    expect(iso(p.from)).toBe('2026-11-08T22:00:00.000Z')
    expect(p.to).toEqual(now)
    // awal di masa depan: rentang kosong di now, tidak terbalik
    const future = resolvePeriod(
      periodQuery.parse({ period: 'custom', fromAt: '2026-11-10T00:00:00Z', toAt: '2026-11-11T00:00:00Z' }),
      now,
    )
    expect(future.from).toEqual(now)
    expect(future.to).toEqual(now)
  })
})
