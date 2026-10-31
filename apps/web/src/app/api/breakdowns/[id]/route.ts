import { handle } from '@/server/http'
import { updateController } from '@/server/modules/breakdowns/breakdowns.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/breakdowns/[id]'>) =>
  updateController(req, (await ctx.params).id),
)
