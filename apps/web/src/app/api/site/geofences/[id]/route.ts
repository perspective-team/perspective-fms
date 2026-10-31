import { handle } from '@/server/http'
import { updateGeofenceController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/site/geofences/[id]'>) =>
  updateGeofenceController(req, (await ctx.params).id),
)
