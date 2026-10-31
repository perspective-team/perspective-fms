import 'server-only'
import { shiftAt } from '@fms/domain'
import { Errors } from '../../http'
import { listUnits, unitExists, unitShiftStats } from './units.repository'

export async function getUnits() {
  return listUnits()
}

/** Statistik shift berjalan satu unit (panel detail). `now` = jam simulasi dari klien/redis. */
export async function getUnitShiftStats(id: string, now: Date) {
  if (!(await unitExists(id))) throw Errors.notFound(`Unit ${id}`)
  const s = shiftAt(now)
  return {
    shiftDate: s.shiftDate,
    shiftCode: s.code,
    ...(await unitShiftStats(id, s.shiftDate, s.code, s.start, s.end)),
  }
}
