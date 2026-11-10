import { shiftByDate } from '@fms/domain'
import { describe, expect, it } from 'vitest'
import type { AttendanceRow } from '@/lib/attendance'
import {
  buildRow,
  orderRows,
  type RawAttendance,
  type RawSession,
  sessionNote,
  summarize,
} from './attendance.rows'
import { attendanceQuery } from './attendance.schema'

const DS = shiftByDate('2020-03-02', 'DS')
const t = (hhmm: string) => new Date(`2020-03-02T${hhmm}:00+08:00`)
const ctx = { shiftStart: DS.start, shiftEnd: DS.end, shiftCrew: 'A' as const, now: t('12:00') }

let nextId = 1
function sess(o: Partial<RawSession> & { unitId: string; loginAt: Date }): RawSession {
  return {
    id: nextId++,
    source: 'tablet',
    logoutAt: null,
    endReason: null,
    hmLogin: 100,
    hmLogout: null,
    hmLogoutSource: null,
    p2h: { failed: [], reasons: {} },
    summary: null,
    next: null,
    ...o,
  }
}

function raw(o: Partial<RawAttendance> & { sessions: RawSession[] }): RawAttendance {
  return {
    operatorId: 'OPR-1001',
    name: 'Agus Setiawan',
    employeeNo: 'BKA-192803',
    crew: 'A',
    role: 'operator',
    scheduledUnitId: 'DT-101',
    ...o,
  }
}

describe('buildRow', () => {
  it('satu operator dua sesi di unit yang sama: satu baris, status dari login pertama, keterangan dari sesi terakhir, durasi dijumlah', () => {
    const r = buildRow(
      raw({
        sessions: [
          sess({ unitId: 'DT-101', loginAt: t('06:40'), hmLogin: 120 }),
          sess({
            unitId: 'DT-101',
            loginAt: t('06:05'),
            logoutAt: t('06:40'),
            endReason: 'replaced',
            next: { operatorId: 'OPR-1001', name: 'Agus Setiawan', unitId: 'DT-101' },
            summary: {
              workSeconds: 2000,
              statusSeconds: {},
              cycles: 0,
              production: [],
              unitKind: 'hauler',
              hmStart: 100,
              hmEnd: null,
            },
          }),
        ],
      }),
      ctx,
    )
    expect(r.status).toBe('on_time')
    expect(r.firstLoginAt).toBe(t('06:05').toISOString())
    expect(r.note).toEqual({ kind: 'working' })
    expect(r.usedUnitId).toBe('DT-101')
    expect(r.tag).toBeNull()
    expect(r.hmStart).toBe(120)
    expect(r.sessionCount).toBe(2)
    // 2000 dtk sesi tertutup + 06:40 sampai 12:00 sesi terbuka
    expect(r.workSeconds).toBe(2000 + (5 * 60 + 20) * 60)
  })

  it('pindah unit: unit dipakai dari sesi terakhir, tag moved', () => {
    const r = buildRow(
      raw({
        operatorId: 'OPR-1003',
        scheduledUnitId: 'DT-103',
        sessions: [
          sess({
            unitId: 'DT-103',
            source: 'sim',
            loginAt: t('06:08'),
            logoutAt: t('07:00'),
            endReason: 'replaced',
            next: { operatorId: 'OPR-1003', name: 'Dedi Kurniawan', unitId: 'DT-305' },
          }),
          sess({ unitId: 'DT-305', loginAt: t('07:00') }),
        ],
      }),
      ctx,
    )
    expect(r.usedUnitId).toBe('DT-305')
    expect(r.tag).toBe('moved')
    expect(r.status).toBe('on_time')
  })

  it('tanpa sesi: belum hadir, durasi null, keterangan null', () => {
    const r = buildRow(raw({ sessions: [] }), ctx)
    expect(r).toMatchObject({
      status: 'not_yet',
      usedUnitId: null,
      workSeconds: null,
      note: null,
      p2h: 'none',
      sessionCount: 0,
      lastLogoutAt: null,
    })
  })

  it('P2H dari sesi terakhir: none, pass, fail', () => {
    const one = (p2h: RawSession['p2h']) =>
      buildRow(raw({ sessions: [sess({ unitId: 'DT-101', loginAt: t('06:00'), p2h })] }), ctx).p2h
    expect(one(null)).toBe('none')
    expect(one({ failed: [] })).toBe('pass')
    expect(one({ failed: ['ban'], reasons: { ban: 'gundul' } })).toBe('fail')
  })

  it('cadangan crew yang sama: di luar jadwal, tag substitute', () => {
    const r = buildRow(
      raw({
        operatorId: 'OPR-1073',
        role: 'operator_spare',
        scheduledUnitId: null,
        sessions: [sess({ unitId: 'DT-106', loginAt: t('06:40') })],
      }),
      ctx,
    )
    expect(r).toMatchObject({ scheduled: false, status: 'off_schedule', tag: 'substitute', lateMin: null })
  })
})

describe('sessionNote', () => {
  const closed = (o: Partial<RawSession>) =>
    sess({ unitId: 'DT-101', loginAt: t('06:00'), logoutAt: t('18:00'), ...o })

  it('keterangan per end_reason dan sesi terbuka', () => {
    expect(sessionNote(sess({ unitId: 'DT-101', loginAt: t('06:00') }), 'OPR-1001')).toEqual({
      kind: 'working',
    })
    for (const kind of ['shift_end', 'logout', 'timeout'] as const)
      expect(sessionNote(closed({ endReason: kind }), 'OPR-1001')).toEqual({
        kind,
        at: t('18:00').toISOString(),
      })
  })

  it('diganti operator lain: note replaced dengan byName', () => {
    expect(
      sessionNote(
        closed({
          endReason: 'replaced',
          next: { operatorId: 'OPR-1003', name: 'Dedi Kurniawan', unitId: 'DT-101' },
        }),
        'OPR-1001',
      ),
    ).toEqual({ kind: 'replaced', at: t('18:00').toISOString(), byName: 'Dedi Kurniawan', toUnitId: null })
  })

  it('ditutup login sendiri di unit lain: note replaced dengan toUnitId', () => {
    expect(
      sessionNote(
        closed({ endReason: 'replaced', next: { operatorId: 'OPR-1001', name: 'Agus', unitId: 'DT-305' } }),
        'OPR-1001',
      ),
    ).toEqual({ kind: 'replaced', at: t('18:00').toISOString(), byName: null, toUnitId: 'DT-305' })
    expect(sessionNote(closed({ endReason: 'replaced' }), 'OPR-1001')).toEqual({
      kind: 'replaced',
      at: t('18:00').toISOString(),
      byName: null,
      toUnitId: null,
    })
  })
})

describe('summarize dan orderRows', () => {
  const row = (o: Partial<AttendanceRow>): AttendanceRow => ({
    operatorId: 'X',
    name: 'X',
    employeeNo: null,
    crew: 'A',
    scheduled: true,
    scheduledUnitId: 'DT-101',
    usedUnitId: null,
    status: 'not_yet',
    lateMin: null,
    tag: null,
    firstLoginAt: null,
    lastLogoutAt: null,
    p2h: 'none',
    hmStart: null,
    hmEnd: null,
    workSeconds: null,
    note: null,
    sessionCount: 0,
    ...o,
  })

  it('hitung per status, terjadwal = baris terjadwal', () => {
    const rows = [
      row({ status: 'on_time' }),
      row({ status: 'on_time' }),
      row({ status: 'late', lateMin: 20 }),
      row({ status: 'absent' }),
      row({ status: 'not_yet' }),
      row({ status: 'off_schedule', scheduled: false, scheduledUnitId: null }),
    ]
    expect(summarize(rows)).toEqual({
      scheduled: 5,
      onTime: 2,
      late: 1,
      notYet: 1,
      absent: 1,
      offSchedule: 1,
    })
  })

  it('terjadwal urut unit lalu nama, di luar jadwal di belakang urut jam masuk', () => {
    const out = orderRows([
      row({
        operatorId: 'c',
        scheduled: false,
        scheduledUnitId: null,
        firstLoginAt: '2020-03-01T23:00:00.000Z',
      }),
      row({ operatorId: 'b', scheduledUnitId: 'DT-102', name: 'B' }),
      row({
        operatorId: 'd',
        scheduled: false,
        scheduledUnitId: null,
        firstLoginAt: '2020-03-01T22:30:00.000Z',
      }),
      row({ operatorId: 'a', scheduledUnitId: 'DT-101', name: 'A' }),
      row({ operatorId: 'e', scheduledUnitId: 'DT-101', name: 'C' }),
    ])
    expect(out.map((r) => r.operatorId)).toEqual(['a', 'e', 'b', 'd', 'c'])
  })
})

describe('attendanceQuery', () => {
  it('kosong atau lengkap lolos, sebagian atau rusak gagal', () => {
    expect(attendanceQuery.safeParse({}).success).toBe(true)
    expect(attendanceQuery.safeParse({ date: '2026-11-07', shift: 'DS' }).success).toBe(true)
    expect(attendanceQuery.safeParse({ date: '2026-11-07' }).success).toBe(false)
    expect(attendanceQuery.safeParse({ date: '2026-02-30', shift: 'DS' }).success).toBe(false)
    expect(attendanceQuery.safeParse({ date: '2026-11-07', shift: 'XS' }).success).toBe(false)
  })
})
