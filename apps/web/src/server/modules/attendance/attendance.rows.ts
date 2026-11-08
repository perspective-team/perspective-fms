/** Baris layar Kehadiran dari data mentah (murni, tanpa IO). Dipakai layar, laci, dan Excel. */
import { attendanceStatus, attendanceTag, type Crew } from '@fms/domain'
import type {
  AttendanceNote,
  AttendanceRow,
  AttendanceSessionDetail,
  AttendanceSummary,
  P2hState,
} from '@/lib/attendance'

export type RawP2h = { failed?: string[]; reasons?: Record<string, string | null> } | null

export type RawSession = Omit<
  AttendanceSessionDetail,
  'loginAt' | 'logoutAt' | 'note' | 'p2h' | 'summaryLive' | 'fitRisks'
> & {
  loginAt: Date
  logoutAt: Date | null
  p2h: RawP2h
  /** risiko form bugar selamat (kosong = fit), null/tidak ada = belum mengisi */
  fitRisks?: string[] | null
  /** sesi yang dimulai tepat saat sesi ini ditutup `replaced` (unit sama atau operator sama) */
  next: { operatorId: string; name: string; unitId: string } | null
}

export type RawAttendance = {
  operatorId: string
  name: string
  employeeNo: string | null
  crew: Crew
  role: string
  /** unit terjadwal (roster crew shift ini), null = tidak terjadwal */
  scheduledUnitId: string | null
  sessions: RawSession[]
}

export type RowContext = { shiftStart: Date; shiftEnd: Date; shiftCrew: Crew; now: Date }

export function sessionNote(s: RawSession, operatorId: string): AttendanceNote {
  if (!s.logoutAt) return { kind: 'working' }
  const at = s.logoutAt.toISOString()
  if (s.endReason === 'replaced') {
    if (!s.next) return { kind: 'replaced', at, byName: null, toUnitId: null }
    return s.next.operatorId === operatorId
      ? { kind: 'replaced', at, byName: null, toUnitId: s.next.unitId }
      : { kind: 'replaced', at, byName: s.next.name, toUnitId: null }
  }
  return { kind: s.endReason ?? 'logout', at }
}

export function p2hState(p: RawP2h): P2hState {
  if (!p) return 'none'
  return (p.failed?.length ?? 0) > 0 ? 'fail' : 'pass'
}

const byLogin = (a: RawSession, b: RawSession) => a.loginAt.getTime() - b.loginAt.getTime() || a.id - b.id

/** Satu baris per operator: status dari login pertama, unit dipakai/P2H/HM/keterangan dari sesi terakhir. */
export function buildRow(raw: RawAttendance, ctx: RowContext): AttendanceRow {
  const sessions = [...raw.sessions].sort(byLogin)
  const last = sessions.at(-1) ?? null
  const scheduled = raw.scheduledUnitId !== null
  const st = attendanceStatus({
    scheduled,
    logins: sessions.map((s) => s.loginAt),
    shiftStart: ctx.shiftStart,
    shiftEnd: ctx.shiftEnd,
    now: ctx.now,
  })
  const usedUnitId = last?.unitId ?? null
  let workSeconds: number | null = null
  for (const s of sessions) {
    const secs = s.logoutAt
      ? (s.summary?.workSeconds ?? (s.logoutAt.getTime() - s.loginAt.getTime()) / 1000)
      : Math.max(0, (ctx.now.getTime() - s.loginAt.getTime()) / 1000)
    workSeconds = (workSeconds ?? 0) + secs
  }
  return {
    operatorId: raw.operatorId,
    name: raw.name,
    employeeNo: raw.employeeNo,
    crew: raw.crew,
    scheduled,
    scheduledUnitId: raw.scheduledUnitId,
    usedUnitId,
    status: st.status,
    lateMin: st.lateMin,
    tag: attendanceTag({
      scheduled,
      scheduledUnitId: raw.scheduledUnitId,
      usedUnitId,
      spare: raw.role === 'operator_spare',
      operatorCrew: raw.crew,
      shiftCrew: ctx.shiftCrew,
    }),
    firstLoginAt: st.firstLoginAt?.toISOString() ?? null,
    lastLogoutAt: last?.logoutAt?.toISOString() ?? null,
    p2h: last ? p2hState(last.p2h) : 'none',
    hmStart: last?.hmLogin ?? null,
    hmEnd: last?.hmLogout ?? null,
    workSeconds: workSeconds === null ? null : Math.round(workSeconds),
    note: last ? sessionNote(last, raw.operatorId) : null,
    sessionCount: sessions.length,
  }
}

export function summarize(rows: readonly AttendanceRow[]): AttendanceSummary {
  const out: AttendanceSummary = { scheduled: 0, onTime: 0, late: 0, notYet: 0, absent: 0, offSchedule: 0 }
  for (const r of rows) {
    if (r.scheduled) out.scheduled++
    if (r.status === 'on_time') out.onTime++
    else if (r.status === 'late') out.late++
    else if (r.status === 'not_yet') out.notYet++
    else if (r.status === 'absent') out.absent++
    else out.offSchedule++
  }
  return out
}

const unitCmp = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/** Terjadwal urut unit terjadwal lalu nama; di luar jadwal di belakang, urut jam masuk. */
export function orderRows(rows: readonly AttendanceRow[]): AttendanceRow[] {
  const sched = rows
    .filter((r) => r.scheduled)
    .sort(
      (a, b) =>
        unitCmp(a.scheduledUnitId ?? '', b.scheduledUnitId ?? '') || a.name.localeCompare(b.name, 'id'),
    )
  const off = rows
    .filter((r) => !r.scheduled)
    .sort(
      (a, b) =>
        (a.firstLoginAt ?? '').localeCompare(b.firstLoginAt ?? '') || a.name.localeCompare(b.name, 'id'),
    )
  return [...sched, ...off]
}
