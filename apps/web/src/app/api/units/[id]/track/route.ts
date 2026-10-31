import { handle } from '@/server/http'
import { trackController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/track'>) =>
  trackController(req, (await ctx.params).id),
)
