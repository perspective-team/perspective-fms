import { scheduleFromWire, setShiftSchedule } from '@fms/domain'
import type { ShiftScheduleWire } from '@fms/shared'

let last: ShiftScheduleWire | null = null

/**
 * Pasang jadwal shift dari server untuk komponen klien (`shiftAt`), cuma di browser. Di server nilainya satu per
 * proses untuk semua site, jadi yang bergantung jadwal menunggu `useMounted()`.
 */
export function applyClientSchedule(
  wire: ShiftScheduleWire,
  isBrowser: boolean = typeof window !== 'undefined',
): void {
  if (!isBrowser || wire === last) return
  last = wire
  setShiftSchedule(scheduleFromWire(wire))
}
