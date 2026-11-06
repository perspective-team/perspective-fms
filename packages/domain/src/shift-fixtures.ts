/**
 * Fixture tes jadwal shift (UTC; WITA = UTC+8). Tidak diekspor dari index paket.
 * Lihat tabel fixture di docs/superpowers/plans/2026-11-07-jam-shift.md Task 2.
 */
import { INITIAL_SCHEDULE, type ShiftSchedule, type ShiftScheduleVersion } from './shift'

export const V0: ShiftScheduleVersion = INITIAL_SCHEDULE[0] as ShiftScheduleVersion

export const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
export const INPUT_B = { dsStart: '05:00', nsStart: '17:00', dsIshomaStart: '10:30', nsIshomaStart: '22:30' }

/** Sabtu 7 Nov 2026 10.00 WITA (Shift Siang berjalan) */
export const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
/** Sabtu 7 Nov 2026 22.00 WITA (Shift Malam berjalan) */
export const NOW_NS = new Date('2026-11-07T14:00:00.000Z')

function version(
  transitionStart: string,
  effectiveFrom: string,
  input: typeof INPUT_A,
): ShiftScheduleVersion {
  return { transitionStart: new Date(transitionStart), effectiveFrom: new Date(effectiveFrom), ...input }
}

/** maju, NS transisi Sab 18.00 sampai Min 07.00 (13 j) */
export const vA = version('2026-11-07T10:00:00.000Z', '2026-11-07T23:00:00.000Z', INPUT_A)
/** mundur, NS transisi sampai Min 05.00 (11 j) */
export const vB = version('2026-11-07T10:00:00.000Z', '2026-11-07T21:00:00.000Z', INPUT_B)
/** maju, DS transisi Min 06.00 sampai 19.00 (13 j) */
export const vC = version('2026-11-07T22:00:00.000Z', '2026-11-08T11:00:00.000Z', INPUT_A)
/** mundur, DS transisi sampai Min 17.00 (11 j) */
export const vD = version('2026-11-07T22:00:00.000Z', '2026-11-08T09:00:00.000Z', INPUT_B)

export const SA: ShiftSchedule = [V0, vA]
export const SB: ShiftSchedule = [V0, vB]
export const SC: ShiftSchedule = [V0, vC]
export const SD: ShiftSchedule = [V0, vD]
