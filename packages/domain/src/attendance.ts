/**
 * Aturan kehadiran operator (murni, tanpa IO). Dipakai layar Kehadiran, Excel, simulator, seed, dan tes.
 * Semua batas menit ada di sini, jangan hardcode di tempat lain.
 */
import type { AttendanceStatus, AttendanceTag } from '@fms/shared'
import type { Crew } from './session'

/** Login pertama paling lambat sekian menit sesudah jam mulai shift masih tepat waktu. */
export const LATE_GRACE_MIN = 15
/** Jeda login operator simulasi sesudah shift mulai: paling cepat, paling lambat (menit). */
export const SIM_LOGIN_MIN_MIN = 2
export const SIM_LOGIN_MAX_MIN = 28
/** Porsi operator simulasi yang login lewat batas tepat waktu. */
export const SIM_LATE_SHARE = 0.15

const MIN_MS = 60_000
const SEC_MS = 1000

export type AttendanceResult = {
  status: AttendanceStatus
  /** menit terlambat, dibulatkan ke atas; null kalau tidak terlambat */
  lateMin: number | null
  firstLoginAt: Date | null
}

/** Status kehadiran satu operator di satu shift dari semua jam login-nya. */
export function attendanceStatus(p: {
  scheduled: boolean
  logins: readonly Date[]
  shiftStart: Date
  shiftEnd: Date
  now: Date
}): AttendanceResult {
  let first: Date | null = null
  for (const l of p.logins) if (!first || l.getTime() < first.getTime()) first = l
  if (!p.scheduled) return { status: 'off_schedule', lateMin: null, firstLoginAt: first }
  if (!first) {
    return {
      status: p.now.getTime() < p.shiftEnd.getTime() ? 'not_yet' : 'absent',
      lateMin: null,
      firstLoginAt: null,
    }
  }
  const diff = first.getTime() - p.shiftStart.getTime()
  if (diff <= LATE_GRACE_MIN * MIN_MS) return { status: 'on_time', lateMin: null, firstLoginAt: first }
  return { status: 'late', lateMin: Math.ceil(diff / MIN_MS), firstLoginAt: first }
}

/** Label tambahan baris kehadiran: pindah unit, pengganti (cadangan crew yang sama), atau di luar jadwal. */
export function attendanceTag(p: {
  scheduled: boolean
  scheduledUnitId: string | null
  usedUnitId: string | null
  spare: boolean
  operatorCrew: Crew
  shiftCrew: Crew
}): AttendanceTag | null {
  if (p.scheduled) {
    return p.usedUnitId && p.usedUnitId !== p.scheduledUnitId ? 'moved' : null
  }
  if (p.spare && p.operatorCrew === p.shiftCrew) return 'substitute'
  return 'off_schedule'
}

/**
 * Jeda login operator simulasi sesudah shift mulai (ms, kelipatan detik). `u1`, `u2` di [0,1).
 * Tepat waktu 2:00 sampai 15:00, terlambat (porsi SIM_LATE_SHARE) 15:01 sampai 28:00.
 */
export function simLoginDelayMs(u1: number, u2: number): number {
  const ms =
    u1 < SIM_LATE_SHARE
      ? LATE_GRACE_MIN * MIN_MS + SEC_MS + u2 * ((SIM_LOGIN_MAX_MIN - LATE_GRACE_MIN) * MIN_MS - SEC_MS)
      : SIM_LOGIN_MIN_MIN * MIN_MS + u2 * (LATE_GRACE_MIN - SIM_LOGIN_MIN_MIN) * MIN_MS
  return Math.round(ms / SEC_MS) * SEC_MS
}
