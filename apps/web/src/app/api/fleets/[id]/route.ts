import { handle } from '@/server/http'
import { deleteController, updateController } from '@/server/modules/fleets/fleets.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/fleets/[id]'>) =>
  updateController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/fleets/[id]'>) =>
  deleteController((await ctx.params).id),
)
