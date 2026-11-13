import { handle } from '@/server/http'
import { updateController } from '@/server/modules/operators/operators.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/operators/[id]'>) =>
  updateController(req, (await ctx.params).id),
)
