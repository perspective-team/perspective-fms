/**
 * Kontrak dan teks layar Kehadiran (dipakai klien, server, dan Excel supaya teksnya sama persis).
 * Aturan status ada di `packages/domain/src/attendance.ts`.
 */
import { type Crew, fmtTime } from '@fms/domain'
import type {
  AttendanceStatus,
  AttendanceTag,
  SessionEndReason,
  SessionSource,
  SessionSummary,
  ShiftCode,
} from '@fms/shared'
import { localized, tr } from '@/lib/i18n'
import type { P2hFindingView } from '@/lib/p2h'

export type AttendanceShift = {
  code: ShiftCode
  name: string
  date: string
  start: string
  end: string
  crew: Crew
}

export type AttendanceSummary = {
  scheduled: number
  onTime: number
  late: number
  notYet: number
  absent: number
  offSchedule: number
}

export type AttendanceNote =
  | { kind: 'working' }
  | { kind: 'shift_end' | 'logout' | 'timeout' | 'repaired'; at: string }
  | { kind: 'replaced'; at: string; byName: string | null; toUnitId: string | null }

export type P2hState = 'pass' | 'fail' | 'none'

export type AttendanceRow = {
  operatorId: string
  name: string
  employeeNo: string | null
  crew: Crew
  scheduled: boolean
  scheduledUnitId: string | null
  usedUnitId: string | null
  status: AttendanceStatus
  lateMin: number | null
  tag: AttendanceTag | null
  firstLoginAt: string | null
  lastLogoutAt: string | null
  p2h: P2hState
  hmStart: number | null
  hmEnd: number | null
  workSeconds: number | null
  note: AttendanceNote | null
  sessionCount: number
}

export type AttendanceView = {
  shift: AttendanceShift
  now: string
  summary: AttendanceSummary
  rows: AttendanceRow[]
}

export type AttendanceSessionDetail = {
  id: number
  unitId: string
  source: SessionSource
  loginAt: string
  logoutAt: string | null
  endReason: SessionEndReason | null
  note: AttendanceNote
  hmLogin: number | null
  hmLogout: number | null
  hmLogoutSource: 'operator' | 'next_operator' | 'system' | 'dispatcher' | null
  /** failed = poin X kode stop (P2H tidak lolos); warnings = poin X yang boleh jalan, perbaiki sesuai tenggat */
  p2h: { state: P2hState; failed: P2hFindingView[]; warnings: P2hFindingView[] }
  /** form bugar selamat: kunci jawaban berisiko (kosong = fit), null = belum mengisi */
  fitRisks: string[] | null
  summary: SessionSummary | null
  summaryLive: boolean
}

export type AttendanceDetail = {
  shift: AttendanceShift
  row: AttendanceRow
  sessions: AttendanceSessionDetail[]
}

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = localized({
  on_time: 'Tepat waktu',
  late: 'Terlambat',
  not_yet: 'Belum hadir',
  absent: 'Tidak hadir',
  off_schedule: 'Di luar jadwal',
})

export const ATTENDANCE_TAG_LABEL: Record<AttendanceTag, string> = localized({
  moved: 'Pindah unit',
  substitute: 'Pengganti',
  off_schedule: 'Di luar jadwal',
})

export const P2H_STATE_LABEL: Record<P2hState, string> = localized({
  pass: 'Lolos',
  fail: 'Tidak lolos',
  none: 'Belum',
})

export const SESSION_SOURCE_LABEL: Record<SessionSource, string> = localized({
  tablet: 'Tablet',
  sim: 'Simulasi',
  import: 'Import histori',
})

export function lateText(min: number): string {
  return tr('+{0} mnt', min)
}

/** Teks status untuk tabel dan Excel: terlambat ikut menit, mis. "Terlambat (+23 mnt)". */
export function statusText(r: Pick<AttendanceRow, 'status' | 'lateMin'>): string {
  const label = ATTENDANCE_STATUS_LABEL[r.status]
  return r.status === 'late' && r.lateMin !== null ? `${label} (${lateText(r.lateMin)})` : label
}

/** Keterangan pulang/diganti/ditutup untuk baris dan sesi. */
export function noteText(note: AttendanceNote | null): string {
  if (!note) return '-'
  switch (note.kind) {
    case 'working':
      return tr('Masih bekerja')
    case 'shift_end':
      return tr('Pulang {0}', fmtTime(note.at))
    case 'logout':
      return tr('Keluar {0}', fmtTime(note.at))
    case 'timeout':
      return tr('Ditutup otomatis')
    case 'repaired':
      return tr('Keluar setelah perbaikan {0}', fmtTime(note.at))
    case 'replaced':
      if (note.byName) return tr('Diganti {0} {1}', note.byName, fmtTime(note.at))
      if (note.toUnitId) return tr('Pindah ke {0} {1}', note.toUnitId, fmtTime(note.at))
      return tr('Diganti {0}', fmtTime(note.at))
  }
}

export const ATTENDANCE_FILTERS = ['scheduled', 'on_time', 'late', 'missing', 'off_schedule'] as const
export type AttendanceFilter = (typeof ATTENDANCE_FILTERS)[number]

export const ATTENDANCE_FILTER_LABEL: Record<AttendanceFilter, string> = localized({
  scheduled: 'Terjadwal',
  on_time: 'Tepat waktu',
  late: 'Terlambat',
  missing: 'Belum/Tidak hadir',
  off_schedule: 'Di luar jadwal',
})

export function matchesFilter(
  row: Pick<AttendanceRow, 'status' | 'scheduled'>,
  f: AttendanceFilter,
): boolean {
  switch (f) {
    case 'scheduled':
      return row.scheduled
    case 'missing':
      return row.status === 'not_yet' || row.status === 'absent'
    default:
      return row.status === f
  }
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** Cocok kalau kata cari ada di nama atau NIK (tanpa beda huruf besar, spasi dirapikan). Kosong = semua. */
export function matchesSearch(row: Pick<AttendanceRow, 'name' | 'employeeNo'>, q: string): boolean {
  const needle = norm(q)
  if (!needle) return true
  return norm(row.name).includes(needle) || norm(row.employeeNo ?? '').includes(needle)
}
