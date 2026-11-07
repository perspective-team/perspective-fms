import { describe, expect, it } from 'vitest'
import { attendanceStatus, attendanceTag, LATE_GRACE_MIN, simLoginDelayMs } from './attendance'
import { shiftByDate } from './shift'

const ds = shiftByDate('2026-11-07', 'DS')
const ns = shiftByDate('2026-11-07', 'NS')
const at = (iso: string) => new Date(iso)

function status(logins: string[], opts: { scheduled?: boolean; now?: Date; shift?: typeof ds } = {}) {
  const shift = opts.shift ?? ds
  return attendanceStatus({
    scheduled: opts.scheduled ?? true,
    logins: logins.map(at),
    shiftStart: shift.start,
    shiftEnd: shift.end,
    now: opts.now ?? shift.end,
  })
}

describe('attendanceStatus', () => {
  it('shift DS 2026-11-07 dari jadwal awal', () => {
    expect(ds.start.toISOString()).toBe('2026-11-06T22:00:00.000Z')
    expect(ds.end.toISOString()).toBe('2026-11-07T10:00:00.000Z')
    expect(LATE_GRACE_MIN).toBe(15)
  })

  it('tepat di batas 15 menit', () => {
    expect(status(['2026-11-06T22:15:00Z'])).toMatchObject({ status: 'on_time', lateMin: null })
    expect(status(['2026-11-06T22:15:01Z'])).toMatchObject({ status: 'late', lateMin: 16 })
    expect(status(['2026-11-06T22:23:00Z'])).toMatchObject({ status: 'late', lateMin: 23 })
  })

  it('login sebelum shift masuk shift itu dan tepat waktu', () => {
    expect(status(['2026-11-07T09:50:00Z'], { shift: ns })).toMatchObject({ status: 'on_time' })
  })

  it('belum hadir sampai tepat jam selesai', () => {
    expect(status([], { now: new Date(ds.end.getTime() - 1) })).toEqual({
      status: 'not_yet',
      lateMin: null,
      firstLoginAt: null,
    })
    expect(status([], { now: ds.end })).toMatchObject({ status: 'absent', lateMin: null })
  })

  it('di luar jadwal', () => {
    expect(status(['2026-11-06T22:40:00Z'], { scheduled: false })).toMatchObject({
      status: 'off_schedule',
      lateMin: null,
    })
  })

  it('banyak sesi pakai login paling awal', () => {
    const r = status(['2026-11-06T23:10:00Z', '2026-11-06T22:05:00Z'])
    expect(r.firstLoginAt?.toISOString()).toBe('2026-11-06T22:05:00.000Z')
    expect(r.status).toBe('on_time')
  })
})

describe('attendanceTag', () => {
  const base = { spare: false, operatorCrew: 'A' as const, shiftCrew: 'A' as const }
  it('label per kasus', () => {
    expect(attendanceTag({ ...base, scheduled: true, scheduledUnitId: 'DT-103', usedUnitId: 'DT-305' })).toBe(
      'moved',
    )
    expect(attendanceTag({ ...base, scheduled: true, scheduledUnitId: 'DT-103', usedUnitId: 'DT-103' })).toBe(
      null,
    )
    expect(attendanceTag({ ...base, scheduled: true, scheduledUnitId: 'DT-103', usedUnitId: null })).toBe(
      null,
    )
    expect(
      attendanceTag({ ...base, spare: true, scheduled: false, scheduledUnitId: null, usedUnitId: 'DT-106' }),
    ).toBe('substitute')
    expect(
      attendanceTag({
        ...base,
        operatorCrew: 'B',
        scheduled: false,
        scheduledUnitId: null,
        usedUnitId: 'DT-107',
      }),
    ).toBe('off_schedule')
    expect(
      attendanceTag({
        ...base,
        spare: true,
        operatorCrew: 'B',
        scheduled: false,
        scheduledUnitId: null,
        usedUnitId: 'DT-107',
      }),
    ).toBe('off_schedule')
  })
})

describe('simLoginDelayMs', () => {
  it('batas tepat waktu dan terlambat', () => {
    expect(simLoginDelayMs(0.5, 0)).toBe(120_000)
    expect(simLoginDelayMs(0.5, 0.999999)).toBe(900_000)
    expect(simLoginDelayMs(0.1, 0)).toBe(901_000)
    expect(simLoginDelayMs(0.1, 0.999999)).toBe(1_680_000)
    for (const [a, b] of [
      [0.3, 0.123],
      [0.01, 0.777],
      [0.9, 0.5],
    ] as const) {
      expect(simLoginDelayMs(a, b) % 1000).toBe(0)
    }
  })

  it('sebaran jeda', () => {
    let s = 42
    const rnd = () => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    let late = 0
    let min = Number.POSITIVE_INFINITY
    let max = 0
    const n = 10_000
    for (let i = 0; i < n; i++) {
      const d = simLoginDelayMs(rnd(), rnd())
      if (d > 900_000) late++
      min = Math.min(min, d)
      max = Math.max(max, d)
    }
    expect(late / n).toBeGreaterThanOrEqual(0.13)
    expect(late / n).toBeLessThanOrEqual(0.17)
    expect(min).toBeGreaterThanOrEqual(120_000)
    expect(max).toBeLessThanOrEqual(1_680_000)
  })
})
