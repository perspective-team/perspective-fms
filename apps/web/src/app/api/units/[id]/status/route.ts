import { handle } from '@/server/http'
import { statusController } from '@/server/modules/unit-control/unit-control.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/status'>) =>
  statusController(req, (await ctx.params).id),
)
