import { describe, expect, it } from 'vitest'
import {
  checkHmEnd,
  crewOfShift,
  inEarlyLoginWindow,
  sessionExpiresAt,
  sessionShiftFor,
  sessionTimedOut,
  shiftForLogin,
  shiftOverdue,
  shiftOverdueMin,
  shiftReminderDue,
  systemHm,
  tabletShift,
  workWindowEnd,
} from './session'

describe('jam selesai shift di tablet', () => {
  const end = new Date('2026-11-07T10:00:00Z')
  const at = (iso: string) => new Date(iso)

  it('pengingat mulai 15 menit sebelum jam selesai, tetap berlaku sesudahnya', () => {
    expect(shiftReminderDue(end, at('2026-11-07T09:44:59Z'))).toBe(false)
    expect(shiftReminderDue(end, at('2026-11-07T09:45:00Z'))).toBe(true)
    expect(shiftReminderDue(end, at('2026-11-07T10:30:00Z'))).toBe(true)
  })

  it('lewat jam shift dihitung menit penuh (minimal 1), sebelum dan tepat di jam selesai bukan lewat', () => {
    expect(shiftOverdue(end, end)).toBe(false)
    expect(shiftOverdueMin(end, end)).toBe(0)
    expect(shiftOverdueMin(end, at('2026-11-07T09:59:00Z'))).toBe(0)
    expect(shiftOverdue(end, at('2026-11-07T10:00:30Z'))).toBe(true)
    expect(shiftOverdueMin(end, at('2026-11-07T10:00:01Z'))).toBe(1)
    expect(shiftOverdueMin(end, at('2026-11-07T10:01:59Z'))).toBe(1)
    expect(shiftOverdueMin(end, at('2026-11-07T10:12:59Z'))).toBe(12)
  })
})

describe('tabletShift', () => {
  const key = (session: Parameters<typeof tabletShift>[0], iso: string) => {
    const s = tabletShift(session, new Date(iso))
    return `${s.shiftDate}|${s.code}`
  }
  const ds = { shiftDate: '2026-11-07', shiftCode: 'DS' as const }

  it('login 05.30 WITA untuk shift siang: sudah hari produksi baru', () => {
    expect(key(ds, '2026-11-06T21:30:00Z')).toBe('2026-11-07|DS')
  })

  it('satu login lanjut ke shift malam lalu ke hari produksi berikutnya', () => {
    expect(key(ds, '2026-11-07T09:59:00Z')).toBe('2026-11-07|DS')
    expect(key(ds, '2026-11-07T10:01:00Z')).toBe('2026-11-07|NS')
    expect(key(ds, '2026-11-07T21:59:00Z')).toBe('2026-11-07|NS')
    expect(key(ds, '2026-11-07T22:01:00Z')).toBe('2026-11-08|DS')
  })

  it('tanpa sesi: shift sekarang', () => {
    expect(key(null, '2026-11-07T16:30:00Z')).toBe('2026-11-07|NS')
  })
})

it('sessionExpiresAt: akhir shift berikutnya + 2 jam', () => {
  // siang 7 Nov: shift malam selesai 8 Nov 06.00 WITA
  expect(sessionExpiresAt({ shiftDate: '2026-11-07', shiftCode: 'DS' }).toISOString()).toBe(
    '2026-11-08T00:00:00.000Z',
  )
  // malam 7 Nov: shift siang 8 Nov selesai 18.00 WITA
  expect(sessionExpiresAt({ shiftDate: '2026-11-07', shiftCode: 'NS' }).toISOString()).toBe(
    '2026-11-08T12:00:00.000Z',
  )
})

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

describe('crewOfShift', () => {
  it('shift siang crew A, shift malam crew B', () => {
    expect(crewOfShift('DS')).toBe('A')
    expect(crewOfShift('NS')).toBe('B')
  })
})

describe('inEarlyLoginWindow', () => {
  it('true 17.50 WITA, false 12.00 dan 17.00 WITA', () => {
    expect(inEarlyLoginWindow(new Date('2026-11-07T09:50:00Z'))).toBe(true)
    expect(inEarlyLoginWindow(new Date('2026-11-07T04:00:00Z'))).toBe(false)
    expect(inEarlyLoginWindow(new Date('2026-11-07T09:00:00Z'))).toBe(false)
  })
})

describe('sessionShiftFor', () => {
  const at1750 = new Date('2026-11-07T09:50:00Z')
  const noon = new Date('2026-11-07T04:00:00Z')

  it('17.50 operator crew malam (B): shift malam hari itu', () => {
    const s = sessionShiftFor({ at: at1750, operatorCrew: 'B' })
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-07')
  })

  it('17.50 operator crew siang (A): tetap shift siang', () => {
    const s = sessionShiftFor({ at: at1750, operatorCrew: 'A' })
    expect(s.code).toBe('DS')
    expect(s.shiftDate).toBe('2026-11-07')
  })

  it('12.00 crew mana pun: shift sekarang', () => {
    expect(sessionShiftFor({ at: noon, operatorCrew: 'A' }).code).toBe('DS')
    expect(sessionShiftFor({ at: noon, operatorCrew: 'B' }).code).toBe('DS')
  })

  it('crew tidak cocok dengan dua shift: jatuh ke shift sekarang', () => {
    const s = sessionShiftFor({ at: at1750, operatorCrew: 'B', crewOf: () => 'A' })
    expect(s.code).toBe('DS')
  })

  it('06.10 hari berikutnya crew siang: shift siang tanggal itu', () => {
    const s = sessionShiftFor({ at: new Date('2026-11-07T22:10:00Z'), operatorCrew: 'A' })
    expect(s.code).toBe('DS')
    expect(s.shiftDate).toBe('2026-11-08')
  })

  // jendela login awal pagi: crew siang dihitung shift siang berikutnya (tidak masuk Kehadiran shift malam)
  it('05.50 crew siang (A): shift siang hari itu, crew malam (B): tetap shift malam kemarin', () => {
    const at0550 = new Date('2026-11-07T21:50:00Z')
    expect(inEarlyLoginWindow(at0550)).toBe(true)
    expect(sessionShiftFor({ at: at0550, operatorCrew: 'A' })).toMatchObject({
      code: 'DS',
      shiftDate: '2026-11-08',
    })
    expect(sessionShiftFor({ at: at0550, operatorCrew: 'B' })).toMatchObject({
      code: 'NS',
      shiftDate: '2026-11-07',
    })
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

describe('systemHm', () => {
  it('ambil angka terbesar, HM tidak pernah mundur', () => {
    expect(systemHm(15780.2, 15781.46, null)).toBe(15781.5)
    expect(systemHm(15790, 15781.4)).toBe(15790)
  })

  it('abaikan angka kosong, negatif, atau rusak', () => {
    expect(systemHm(null, undefined, -1, Number.NaN, 12.3)).toBe(12.3)
  })

  it('tanpa angka sama sekali = null', () => {
    expect(systemHm()).toBeNull()
    expect(systemHm(null, undefined)).toBeNull()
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
