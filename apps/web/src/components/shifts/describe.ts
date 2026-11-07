import {
  fmtClock,
  fmtDuration,
  fmtQty,
  fmtTime,
  fmtWeekday,
  fmtWeekdayDate,
  SHIFT_NAMES,
  type ShiftChangeInput,
} from '@fms/domain'
import type { ShiftCode } from '@fms/shared'
import { tr, trData } from '@/lib/i18n'

const H = 3_600_000

/** Panjang shift: jam bulat `13 jam`, selain itu `12 j 15 mnt`. */
export function lengthLabel(ms: number): string {
  if (ms % H === 0) return fmtQty(ms / H, 'jam')
  return fmtDuration(ms / 1000)
}

/** Tiga kalimat ringkasan perubahan jadwal (pratinjau, dialog simpan, kartu Terjadwal). */
export function describePlan(p: {
  transition: { code: ShiftCode; start: string; end: string }
  version: ShiftChangeInput
}): { lead: string; transition: string; after: string } {
  const t = new Date(p.transition.start)
  const e = new Date(p.transition.end)
  const ds = fmtClock(p.version.dsStart)
  const ns = fmtClock(p.version.nsStart)
  return {
    lead: tr(
      'Berlaku mulai {0} {1} {2}.',
      trData(SHIFT_NAMES[p.transition.code]),
      fmtWeekdayDate(t),
      fmtTime(t),
    ),
    transition: tr(
      'Shift ini jadi {0} sampai {1} {2} ({3}).',
      fmtTime(t),
      fmtWeekday(e),
      fmtTime(e),
      lengthLabel(e.getTime() - t.getTime()),
    ),
    after: tr(
      'Mulai {0} {1}: Shift Siang {2} sampai {3}, Shift Malam {3} sampai {2}.',
      fmtWeekdayDate(e),
      fmtTime(e),
      ds,
      ns,
    ),
  }
}
