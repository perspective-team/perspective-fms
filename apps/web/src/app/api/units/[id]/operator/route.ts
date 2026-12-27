import { handle } from '@/server/http'
import { operatorController } from '@/server/modules/unit-control/unit-control.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/operator'>) =>
  operatorController(req, (await ctx.params).id),
)
