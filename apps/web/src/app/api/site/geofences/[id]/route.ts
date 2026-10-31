import { handle } from '@/server/http'
import { removeController, updateController } from '@/server/modules/geofences/geofences.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/site/geofences/[id]'>) =>
  updateController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/site/geofences/[id]'>) =>
  removeController((await ctx.params).id),
)
