import { scheduleFromWire, setShiftSchedule } from '@fms/domain'
import type { ShiftScheduleWire } from '@fms/shared'

let last: ShiftScheduleWire | null = null

/**
 * Pasang jadwal shift dari server di browser (`shiftAt` di komponen klien ikut jadwal ini). Saat SSR
 * tidak melakukan apa pun: proses server memakai jadwal hasil `syncShiftSchedule`.
 */
export function applyClientSchedule(
  wire: ShiftScheduleWire,
  isBrowser: boolean = typeof window !== 'undefined',
): void {
  if (!isBrowser || wire === last) return
  last = wire
  setShiftSchedule(scheduleFromWire(wire))
}
