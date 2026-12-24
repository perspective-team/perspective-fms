import { scheduleFromWire, setShiftSchedule } from '@fms/domain'
import type { ShiftScheduleWire } from '@fms/shared'

let last: ShiftScheduleWire | null = null

/**
 * Pasang jadwal shift dari server untuk komponen klien (`shiftAt`). Saat SSR dipasang tiap render: komponen klien
 * di sana tidak kebagian resolver site (`server/shift-schedule.ts`), dan render sebelumnya bisa milik site lain.
 */
export function applyClientSchedule(
  wire: ShiftScheduleWire,
  isBrowser: boolean = typeof window !== 'undefined',
): void {
  if (isBrowser && wire === last) return
  last = wire
  setShiftSchedule(scheduleFromWire(wire))
}
