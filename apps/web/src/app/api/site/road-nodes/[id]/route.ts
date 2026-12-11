import { handle } from '@/server/http'
import { moveNodeController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/site/road-nodes/[id]'>) =>
  moveNodeController(req, (await ctx.params).id),
)
