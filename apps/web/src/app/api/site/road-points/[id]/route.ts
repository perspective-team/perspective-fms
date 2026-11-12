import { handle } from '@/server/http'
import { staRemoveController, staUpdateController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/site/road-points/[id]'>) =>
  staUpdateController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/site/road-points/[id]'>) =>
  staRemoveController((await ctx.params).id),
)
