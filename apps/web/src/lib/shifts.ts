// Tipe respon API Jam shift (dipakai server dan klien, tanpa `server-only`).
import type { ShiftField, ShiftPlanErrorCode } from '@fms/domain'
import type { ShiftCode, ShiftScheduleVersionWire, ShiftScheduleWire } from '@fms/shared'

/**
 * `active` = berlaku sekarang, `transition` = shift transisinya sedang berjalan, `scheduled` = belum mulai,
 * `past` = sudah digantikan versi lain, `cancelled` = dibatalkan sebelum berlaku.
 */
export type ShiftVersionStatus = 'active' | 'transition' | 'scheduled' | 'past' | 'cancelled'

export type ShiftVersionRow = ShiftScheduleVersionWire & {
  id: number
  status: ShiftVersionStatus
  createdByName: string | null
  createdAt: string
  cancelledAt: string | null
  cancelledByName: string | null
}

export type ShiftsOverview = {
  /** jam site saat data dibuat */
  now: string
  /** lebar jendela ISHOMA (menit) = durasi x grup */
  ishomaWindowMin: number
  ishoma: { durationMin: number; groups: number }
  /** terbaru dulu */
  versions: ShiftVersionRow[]
}

export type PreviewTransition = { code: ShiftCode; shiftDate: string; start: string; end: string }

export type PreviewResult =
  | {
      ok: true
      now: string
      version: ShiftScheduleVersionWire
      transition: PreviewTransition
      replacesScheduled: boolean
    }
  | { ok: false; now: string; code: ShiftPlanErrorCode; field: ShiftField | null; message: string }

/** Jadwal ringkas untuk browser (versi yang berlaku + sesudahnya). */
export type ClientSchedule = { versions: ShiftScheduleWire }
