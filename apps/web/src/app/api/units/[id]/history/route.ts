import { handle } from '@/server/http'
import { historyController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/history'>) =>
  historyController(req, (await ctx.params).id),
)
