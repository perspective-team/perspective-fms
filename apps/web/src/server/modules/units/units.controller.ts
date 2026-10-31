import 'server-only'
import { KEYS } from '@fms/shared'
import { z } from 'zod'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { redis } from '../../redis'
import { getUnitShiftStats, getUnits } from './units.service'

const idSchema = z.string().regex(/^[A-Z]{2}-\d{2,3}$/, 'Kode unit tidak valid')

/** Jam site sekarang: jam simulasi kalau ada, kalau tidak jam server. */
export async function siteNow(): Promise<Date> {
  const t = await redis()
    .hget(KEYS.simClock, 'simTime')
    .catch(() => null)
  const d = t ? new Date(t) : new Date()
  return Number.isNaN(d.getTime()) ? new Date() : d
}

export async function listUnitsController() {
  await requireAccess()
  return ok(await getUnits())
}

export async function unitStatsController(rawId: string) {
  await requireAccess()
  const id = idSchema.parse(rawId)
  return ok(await getUnitShiftStats(id, await siteNow()))
}
