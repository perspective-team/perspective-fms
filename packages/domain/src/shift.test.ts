import { describe, expect, it } from 'vitest'
import { previousShift, shiftAt, shiftByDate, shiftProgress, siteDate } from './shift'

describe('shift WITA', () => {
  it('siang: 06.00 sampai 18.00 WITA', () => {
    const s = shiftAt(new Date('2026-11-05T02:42:00Z')) // 10.42 WITA
    expect(s.code).toBe('DS')
    expect(s.shiftDate).toBe('2026-11-05')
    expect(s.start.toISOString()).toBe('2026-11-04T22:00:00.000Z')
    expect(s.end.toISOString()).toBe('2026-11-05T10:00:00.000Z')
  })

  it('malam sebelum tengah malam: shift_date hari itu', () => {
    const s = shiftAt(new Date('2026-11-05T12:00:00Z')) // 20.00 WITA
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-05')
  })

  it('malam setelah tengah malam: shift_date = tanggal mulai', () => {
    const s = shiftAt(new Date('2026-11-05T18:30:00Z')) // 6 Nov 02.30 WITA
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-05')
    expect(s.end.toISOString()).toBe('2026-11-05T22:00:00.000Z')
  })

  it('batas tepat 06.00 masuk shift siang', () => {
    const s = shiftAt(new Date('2026-11-05T22:00:00Z')) // 6 Nov 06.00 WITA
    expect(s.code).toBe('DS')
    expect(s.shiftDate).toBe('2026-11-06')
  })

  it('shiftByDate & previousShift', () => {
    const ns = shiftByDate('2026-11-05', 'NS')
    expect(ns.start.toISOString()).toBe('2026-11-05T10:00:00.000Z')
    const prev = previousShift(ns)
    expect(prev.code).toBe('DS')
    expect(prev.shiftDate).toBe('2026-11-05')
  })

  it('progres shift', () => {
    const s = shiftByDate('2026-11-05', 'DS')
    expect(shiftProgress(s, new Date('2026-11-05T04:00:00Z'))).toBeCloseTo(0.5)
  })

  it('tanggal kalender WITA', () => {
    expect(siteDate(new Date('2026-11-05T17:00:00Z'))).toBe('2026-11-06')
  })
})
