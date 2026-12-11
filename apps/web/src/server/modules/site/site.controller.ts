import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { siteNow } from '../units/units.controller'
import { fleets } from './site.repository'
import { trailQuerySchema } from './trail.schema'
import { getTrail } from './trail.service'

export async function fleetsController() {
  await requireAccess()
  return ok(await fleets())
}

/** GET /api/site/trail?hours=1|8|24|72|168&fleetId=F1: jejak hauler, butuh `site_editor`. */
export async function trailController(req: Request) {
  await requireAccess('site_editor')
  const q = new URL(req.url).searchParams
  const { hours, fleetId } = trailQuerySchema.parse({
    hours: q.get('hours') ?? undefined,
    fleetId: q.get('fleetId') || undefined,
  })
  return ok(await getTrail(hours, fleetId ?? null, await siteNow()))
}
