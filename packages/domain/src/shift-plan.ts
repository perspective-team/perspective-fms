/**
 * Rencana perubahan jam shift: validasi input + hitung shift transisi dan waktu berlaku.
 * Murni (tanpa IO). Lihat docs/superpowers/specs/2026-11-07-jam-shift-design.md bagian "Model jadwal".
 */
import type { ShiftCode } from '@fms/shared'
import {
  plusDays,
  SHIFT_NAMES,
  type ShiftInfo,
  type ShiftSchedule,
  type ShiftScheduleVersion,
  scheduleStatus,
  shiftAtIn,
  siteDate,
  siteMinuteOfDay,
} from './shift'

export const SHIFT_STEP_MIN = 15
export const SHIFT_MIN_H = 8
export const SHIFT_MAX_H = 16
export const TRANSITION_MIN_H = 6
export const TRANSITION_MAX_H = 18

export type ShiftChangeInput = {
  dsStart: string
  nsStart: string
  dsIshomaStart: string
  nsIshomaStart: string
}
export type ShiftField = keyof ShiftChangeInput

export type ShiftPlanErrorCode =
  | 'format'
  | 'step'
  | 'order'
  | 'length'
  | 'ishoma_ds'
  | 'ishoma_ns'
  | 'unchanged'
  | 'transition'
  | 'date'

export type ShiftPlan =
  | { ok: true; version: ShiftScheduleVersion; transition: ShiftInfo; replacesScheduled: boolean }
  | { ok: false; code: ShiftPlanErrorCode; field: ShiftField | null; message: string }

export const SHIFT_PLAN_MESSAGES: Record<ShiftPlanErrorCode, string> = {
  format: 'Format jam HH:MM, contoh 06:00.',
  step: 'Jam harus kelipatan 15 menit.',
  order: 'Shift Siang harus mulai lebih awal dari Shift Malam di hari yang sama.',
  length: 'Panjang tiap shift harus 8 sampai 16 jam.',
  ishoma_ds: 'ISHOMA Shift Siang harus di dalam jam Shift Siang.',
  ishoma_ns: 'ISHOMA Shift Malam harus di dalam jam Shift Malam.',
  unchanged: 'Jadwal baru sama dengan jadwal yang berlaku.',
  transition: 'Geser jam shift maksimal 6 jam sekali ubah.',
  date: 'Shift transisi jadi pindah tanggal. Geser jam lebih sedikit.',
}

const FIELDS: readonly ShiftField[] = ['dsStart', 'nsStart', 'dsIshomaStart', 'nsIshomaStart']
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY_MIN = 24 * 60
const H = 3_600_000

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function fail(code: ShiftPlanErrorCode, field: ShiftField | null): ShiftPlan {
  return { ok: false, code, field, message: SHIFT_PLAN_MESSAGES[code] }
}

const startField = (code: ShiftCode): ShiftField => (code === 'DS' ? 'dsStart' : 'nsStart')

/**
 * Rencanakan perubahan jadwal yang disimpan pada `now` (jam site). Perubahan berlaku lewat satu shift
 * transisi: shift berikutnya setelah shift yang sedang berjalan, mulai di jam lama dan selesai di batas
 * pertama jadwal baru. Perubahan terjadwal yang belum mulai digantikan.
 */
export function planShiftChange(
  schedule: ShiftSchedule,
  now: Date,
  input: ShiftChangeInput,
  opts: { ishomaWindowMin: number },
): ShiftPlan {
  for (const f of FIELDS) if (!HHMM.test(input[f])) return fail('format', f)
  for (const f of FIELDS) if (minutes(input[f]) % SHIFT_STEP_MIN !== 0) return fail('step', f)

  const ds = minutes(input.dsStart)
  const ns = minutes(input.nsStart)
  if (ds >= ns) return fail('order', 'nsStart')
  if (ns - ds < SHIFT_MIN_H * 60 || ns - ds > SHIFT_MAX_H * 60) return fail('length', 'nsStart')

  const w = opts.ishomaWindowMin
  const dsIsh = minutes(input.dsIshomaStart)
  if (dsIsh < ds || dsIsh + w > ns) return fail('ishoma_ds', 'dsIshomaStart')
  let nsIsh = minutes(input.nsIshomaStart)
  if (nsIsh < ns) nsIsh += DAY_MIN
  if (nsIsh + w > ds + DAY_MIN) return fail('ishoma_ns', 'nsIshomaStart')

  const { scheduled } = scheduleStatus(schedule, now)
  const base = scheduled ? schedule.filter((v) => v !== scheduled) : schedule
  const last = base[base.length - 1] as ShiftScheduleVersion
  if (FIELDS.every((f) => last[f] === input[f])) return fail('unchanged', null)

  const t = shiftAtIn(base, now).end
  const next = shiftAtIn(base, t)
  const after: ShiftCode = next.code === 'DS' ? 'NS' : 'DS'
  const field = startField(after)
  const target = minutes(input[field])
  // instan pertama > T yang jam lokalnya = jam mulai shift `after` di jadwal baru
  let delta = target - siteMinuteOfDay(t)
  if (delta <= 0) delta += DAY_MIN
  const e = new Date(t.getTime() + delta * 60_000)

  const len = e.getTime() - t.getTime()
  if (len < TRANSITION_MIN_H * H || len > TRANSITION_MAX_H * H) return fail('transition', field)
  const expectedDate = next.code === 'NS' ? plusDays(siteDate(t), 1) : siteDate(t)
  if (siteDate(e) !== expectedDate) return fail('date', field)

  return {
    ok: true,
    version: {
      effectiveFrom: e,
      transitionStart: new Date(t.getTime()),
      dsStart: input.dsStart,
      nsStart: input.nsStart,
      dsIshomaStart: input.dsIshomaStart,
      nsIshomaStart: input.nsIshomaStart,
    },
    transition: {
      code: next.code,
      name: SHIFT_NAMES[next.code],
      shiftDate: siteDate(t),
      start: new Date(t.getTime()),
      end: new Date(e.getTime()),
    },
    replacesScheduled: scheduled !== null,
  }
}
