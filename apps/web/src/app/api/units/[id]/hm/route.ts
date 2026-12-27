import { handle } from '@/server/http'
import { hmController } from '@/server/modules/unit-control/unit-control.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/hm'>) =>
  hmController(req, (await ctx.params).id),
)
