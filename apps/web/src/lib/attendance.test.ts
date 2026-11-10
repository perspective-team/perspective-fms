import { setLocaleResolver } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { matchesFilter, matchesSearch, noteText, statusText } from './attendance'

afterEach(() => setLocaleResolver(() => 'id'))

describe('teks kehadiran', () => {
  it('statusText: terlambat ikut menit', () => {
    expect(statusText({ status: 'late', lateMin: 23 })).toBe('Terlambat (+23 mnt)')
    expect(statusText({ status: 'on_time', lateMin: null })).toBe('Tepat waktu')
    setLocaleResolver(() => 'en')
    expect(statusText({ status: 'late', lateMin: 23 })).toBe('Late (+23 min)')
  })

  it('noteText: pulang, diganti, pindah, masih bekerja', () => {
    expect(noteText({ kind: 'shift_end', at: '2026-11-07T10:05:00Z' })).toBe('Pulang 18.05')
    expect(
      noteText({ kind: 'replaced', at: '2026-11-07T11:20:00Z', byName: 'Dedi Kurniawan', toUnitId: null }),
    ).toBe('Diganti Dedi Kurniawan 19.20')
    expect(noteText({ kind: 'replaced', at: '2026-11-07T11:20:00Z', byName: null, toUnitId: 'DT-305' })).toBe(
      'Pindah ke DT-305 19.20',
    )
    expect(noteText({ kind: 'replaced', at: '2026-11-07T11:20:00Z', byName: null, toUnitId: null })).toBe(
      'Diganti 19.20',
    )
    expect(noteText({ kind: 'logout', at: '2026-11-07T11:20:00Z' })).toBe('Keluar 19.20')
    expect(noteText({ kind: 'timeout', at: '2026-11-07T11:20:00Z' })).toBe('Ditutup otomatis')
    expect(noteText({ kind: 'working' })).toBe('Masih bekerja')
    expect(noteText(null)).toBe('-')
  })

  it('filter dan cari', () => {
    expect(matchesFilter({ status: 'absent', scheduled: true }, 'missing')).toBe(true)
    expect(matchesFilter({ status: 'not_yet', scheduled: true }, 'missing')).toBe(true)
    expect(matchesFilter({ status: 'late', scheduled: true }, 'on_time')).toBe(false)
    expect(matchesFilter({ status: 'off_schedule', scheduled: false }, 'scheduled')).toBe(false)
    const r = { name: 'Agus Setiawan', employeeNo: 'BKA-192803' }
    expect(matchesSearch(r, '  AGUS   set')).toBe(true)
    expect(matchesSearch(r, 'bka-1928')).toBe(true)
    expect(matchesSearch(r, 'dedi')).toBe(false)
    expect(matchesSearch(r, '')).toBe(true)
  })
})
