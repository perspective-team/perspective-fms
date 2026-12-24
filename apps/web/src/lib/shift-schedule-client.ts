import { scheduleFromWire, setShiftSchedule } from '@fms/domain'
import type { ShiftScheduleWire } from '@fms/shared'

let last: ShiftScheduleWire | null = null

/**
 * Pasang jadwal shift dari server untuk komponen klien (`shiftAt`). Saat SSR dipasang tiap render: komponen klien
 * di sana tidak kebagian resolver site (`server/shift-schedule.ts`), dan render sebelumnya bisa milik site lain.
 */
// shortcut: jadwal SSR satu per proses, HTML pertama bisa salah jadwal kalau dua site dirender bersamaan; bereskan di tahap 3 sebelum web melayani dua site
export function applyClientSchedule(
  wire: ShiftScheduleWire,
  isBrowser: boolean = typeof window !== 'undefined',
): void {
  if (isBrowser && wire === last) return
  last = wire
  setShiftSchedule(scheduleFromWire(wire))
}
