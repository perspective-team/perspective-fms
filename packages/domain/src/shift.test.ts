import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SITE_TZ, setSiteTimeZone } from './format'
import {
  currentShiftSchedule,
  INITIAL_SCHEDULE,
  previousShift,
  setShiftSchedule,
  setShiftScheduleResolver,
  shiftAt,
  shiftByDate,
  shiftProgress,
  siteDate,
  startOfSiteDate,
} from './shift'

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

describe('shift WIT (profil wbn, zona site Asia/Jayapura)', () => {
  beforeEach(() => setSiteTimeZone('Asia/Jayapura'))
  afterEach(() => setSiteTimeZone(DEFAULT_SITE_TZ))

  it('DS 06.00 sampai 18.00 WIT = 21.00 sampai 09.00 UTC', () => {
    const s = shiftByDate('2026-11-25', 'DS')
    expect(s.start.toISOString()).toBe('2026-11-24T21:00:00.000Z')
    expect(s.end.toISOString()).toBe('2026-11-25T09:00:00.000Z')
    expect(shiftAt(new Date('2026-11-24T21:00:00Z')).code).toBe('DS')
    expect(shiftAt(new Date('2026-11-24T20:59:59Z')).code).toBe('NS')
  })

  it('25 Nov 02.00 WIT masuk NS tanggal 24 Nov', () => {
    const s = shiftAt(new Date('2026-11-24T17:00:00Z')) // 25 Nov 02.00 WIT
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-24')
    expect(s.start.toISOString()).toBe('2026-11-24T09:00:00.000Z')
    expect(s.end.toISOString()).toBe('2026-11-24T21:00:00.000Z')
  })

  it('tanggal dan awal hari kalender WIT', () => {
    expect(siteDate(new Date('2026-11-24T15:00:00Z'))).toBe('2026-11-25')
    expect(siteDate(new Date('2026-11-24T14:59:00Z'))).toBe('2026-11-24')
    expect(startOfSiteDate('2026-11-25').toISOString()).toBe('2026-11-24T15:00:00.000Z')
  })
})

describe('resolver jadwal shift', () => {
  afterEach(() => {
    setShiftScheduleResolver(null)
    setShiftSchedule(INITIAL_SCHEDULE)
  })

  it('resolver jadwal menang atas setShiftSchedule, null mengembalikan', () => {
    const a = [...INITIAL_SCHEDULE]
    const b = [...INITIAL_SCHEDULE]
    setShiftSchedule(a)
    setShiftScheduleResolver(() => b)
    expect(currentShiftSchedule()).toBe(b)
    setShiftScheduleResolver(null)
    expect(currentShiftSchedule()).toBe(a)
  })

  it('salinan modul lain (komponen klien saat SSR) tidak kena resolver, tetap memakai setShiftSchedule', async () => {
    const a = [...INITIAL_SCHEDULE]
    setShiftSchedule(a)
    setShiftScheduleResolver(() => {
      throw new Error('konteks site kosong')
    })
    vi.resetModules()
    const ssr = await import('./shift')
    expect(ssr.currentShiftSchedule()).toBe(a)
  })
})
