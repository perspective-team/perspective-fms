import { DEFAULT_SITE_TZ as SITE_TZ, setDisplayTimeZone } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { etaFromClock, etaParts } from './breakdown-eta'

// 13.00 WITA (UTC+8)
const now = new Date('2026-11-08T05:00:00Z')

describe('etaFromClock', () => {
  it('jam yang belum lewat = hari ini', () => {
    expect(etaFromClock('14:30', now)?.toISOString()).toBe('2026-11-08T06:30:00.000Z')
    expect(etaFromClock('14.30', now)?.toISOString()).toBe('2026-11-08T06:30:00.000Z')
  })

  it('jam yang sudah lewat (atau tepat sekarang) = besok', () => {
    expect(etaFromClock('06:00', now)?.toISOString()).toBe('2026-11-08T22:00:00.000Z')
    expect(etaFromClock('13:00', now)?.toISOString()).toBe('2026-11-09T05:00:00.000Z')
  })

  it('format salah = null', () => {
    expect(etaFromClock('25:00', now)).toBeNull()
    expect(etaFromClock('14:61', now)).toBeNull()
    expect(etaFromClock('jam 2', now)).toBeNull()
  })
})

describe('etaParts', () => {
  it('hari ini, besok, atau tanggal lain', () => {
    expect(etaParts('2026-11-08T06:30:00Z', now)).toEqual({ day: 'today', text: '14.30' })
    expect(etaParts('2026-11-08T22:00:00Z', now)).toEqual({ day: 'tomorrow', text: '06.00' })
    expect(etaParts('2026-11-10T01:00:00Z', now).day).toBe('other')
  })
})

describe('zona tampilan WIB', () => {
  afterEach(() => setDisplayTimeZone(SITE_TZ))

  it('jam input dan tampilan ikut WIB (12.00 WIB sekarang)', () => {
    setDisplayTimeZone('Asia/Jakarta')
    expect(etaFromClock('14:30', now)?.toISOString()).toBe('2026-11-08T07:30:00.000Z')
    expect(etaParts('2026-11-08T07:30:00Z', now)).toEqual({ day: 'today', text: '14.30' })
    // 23.30 WITA = 22.30 WIB, masih hari ini di WIB
    expect(etaParts('2026-11-08T15:30:00Z', now).day).toBe('today')
  })
})
