import { handle } from '@/server/http'
import { signRemoveController, signUpdateController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/site/road-signs/[id]'>) =>
  signUpdateController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/site/road-signs/[id]'>) =>
  signRemoveController((await ctx.params).id),
)
