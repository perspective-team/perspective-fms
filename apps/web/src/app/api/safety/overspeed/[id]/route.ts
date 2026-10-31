import { handle } from '@/server/http'
import { overspeedUpdateController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/safety/overspeed/[id]'>) =>
  overspeedUpdateController(req, (await ctx.params).id),
)
