import { describe, expect, it } from 'vitest'
import { checkHmEnd, sessionTimedOut, shiftForLogin, workWindowEnd } from './session'

describe('shiftForLogin', () => {
  it('login 17.50 WITA masuk shift malam hari itu', () => {
    const s = shiftForLogin(new Date('2026-11-07T09:50:00Z'))
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-07')
  })

  it('login 17.00 WITA masih shift siang', () => {
    expect(shiftForLogin(new Date('2026-11-07T09:00:00Z')).code).toBe('DS')
  })

  it('login 06.10 WITA hari berikutnya masuk shift siang tanggal itu', () => {
    const s = shiftForLogin(new Date('2026-11-07T22:10:00Z'))
    expect(s.code).toBe('DS')
    expect(s.shiftDate).toBe('2026-11-08')
  })
})

describe('checkHmEnd', () => {
  it('HM akhir sama dengan HM awal lolos tanpa selisih', () => {
    expect(checkHmEnd({ hmEnd: 15780.2, hmStart: 15780.2, workSeconds: 3600 })).toEqual({
      ok: true,
      gapHours: 0,
      largeGap: false,
    })
  })

  it('HM akhir di bawah HM awal ditolak', () => {
    expect(checkHmEnd({ hmEnd: 15779.9, hmStart: 15780.2, workSeconds: 3600 })).toEqual({
      ok: false,
      code: 'below_start',
      min: 15780.2,
    })
  })

  it('selisih lebih dari jam kerja plus toleransi ditandai besar', () => {
    const big = checkHmEnd({ hmEnd: 15793.3, hmStart: 15780.2, workSeconds: 12 * 3600 })
    expect(big).toMatchObject({ ok: true, largeGap: true })
    const edge = checkHmEnd({ hmEnd: 15793.2, hmStart: 15780.2, workSeconds: 12 * 3600 })
    expect(edge).toMatchObject({ ok: true, largeGap: false })
  })

  it('tanpa HM awal selalu lolos', () => {
    expect(checkHmEnd({ hmEnd: 100, hmStart: null, workSeconds: 3600 })).toEqual({
      ok: true,
      gapHours: 0,
      largeGap: false,
    })
  })
})

describe('sessionTimedOut', () => {
  const shiftEnd = new Date('2026-11-07T10:00:00Z')
  const wallNowMs = 1_000_000_000_000

  it('belum lewat 2 jam sesudah shift selesai: belum timeout', () => {
    const simNow = new Date('2026-11-07T11:59:00Z')
    expect(sessionTimedOut({ shiftEnd, simNow, lastSeenMs: null, wallNowMs })).toBe(false)
  })

  const simNow = new Date('2026-11-07T12:00:00Z')

  it('lewat 2 jam dan tablet tidak pernah terlihat: timeout', () => {
    expect(sessionTimedOut({ shiftEnd, simNow, lastSeenMs: null, wallNowMs })).toBe(true)
  })

  it('tablet masih terlihat 10 menit lalu: belum timeout', () => {
    expect(sessionTimedOut({ shiftEnd, simNow, lastSeenMs: wallNowMs - 10 * 60_000, wallNowMs })).toBe(false)
  })

  it('tablet terakhir terlihat 30 menit lalu: timeout', () => {
    expect(sessionTimedOut({ shiftEnd, simNow, lastSeenMs: wallNowMs - 30 * 60_000, wallNowMs })).toBe(true)
  })
})

describe('workWindowEnd', () => {
  const logoutAt = new Date('2026-11-07T10:30:00Z')
  const lastSeenAt = new Date('2026-11-07T10:05:00Z')

  it('shift_end mengabaikan lastSeen', () => {
    expect(workWindowEnd({ reason: 'shift_end', logoutAt, lastSeenAt })).toEqual(logoutAt)
  })

  it('timeout memakai lastSeen yang lebih awal', () => {
    expect(workWindowEnd({ reason: 'timeout', logoutAt, lastSeenAt })).toEqual(lastSeenAt)
  })

  it('lastSeen null jatuh ke logoutAt', () => {
    expect(workWindowEnd({ reason: 'timeout', logoutAt, lastSeenAt: null })).toEqual(logoutAt)
  })

  it('lastSeen yang lebih akhir dari logout tidak dipakai', () => {
    const late = new Date('2026-11-07T11:00:00Z')
    expect(workWindowEnd({ reason: 'logout', logoutAt, lastSeenAt: late })).toEqual(logoutAt)
  })
})
