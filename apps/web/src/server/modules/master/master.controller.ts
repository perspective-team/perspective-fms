import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { delayCodes } from './master.repository'

export async function delayCodesController() {
  await requireAccess()
  return ok(await delayCodes())
}

export async function quickMessagesController() {
  await requireAccess()
  const { masterFiles } = await import('@fms/shared/master')
  return ok(masterFiles.quickMessages())
}

export async function operatorsController() {
  await requireAccess()
  const { operators } = await import('./master.repository')
  return ok(await operators())
}

export async function masterOverviewController() {
  await requireAccess('master')
  const repo = await import('./master.repository')
  const [units, operators, roads, geofences, codes] = await Promise.all([
    repo.unitsDetail(),
    repo.operatorsDetail(),
    repo.roadsDetail(),
    repo.geofencesDetail(),
    repo.delayCodes(),
  ])
  return ok({
    units,
    operators,
    roads,
    geofences: geofences.map((g) => ({ ...g, updatedAt: g.updatedAt.toISOString() })),
    delayCodes: codes,
  })
}

/** Ubah geofence ringan (aktif, batas speed, nama). Worker memuat ulang tanpa restart. */
export async function updateGeofenceController(req: Request, rawId: string) {
  const user = await requireAccess('master', 'dispatch')
  const { z } = await import('zod')
  const id = z
    .string()
    .regex(/^GF-[A-Z0-9-]+$/)
    .parse(rawId)
  const body = await parseJson(
    req,
    z.object({
      isActive: z.boolean().optional(),
      speedLimitKmh: z.number().int().min(5).max(80).nullable().optional(),
      name: z.string().trim().min(3).max(80).optional(),
    }),
  )
  const repo = await import('./master.repository')
  const r = await repo.updateGeofence(id, body)
  if (!r) {
    const { Errors } = await import('../../http')
    throw Errors.notFound('Geofence')
  }
  const { publishOps } = await import('../../ops')
  const { siteNow } = await import('../units/units.controller')
  await publishOps({
    type: 'geofence_changed',
    ts: (await siteNow()).toISOString(),
    actor: user.userId,
    geofenceId: id,
  })
  return ok({ id, ...body })
}
