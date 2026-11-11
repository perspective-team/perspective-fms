import { handle } from '@/server/http'
import { tabController } from '@/server/modules/units/units.controller'

const controller = tabController('fuel')

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/fuel'>) =>
  controller(req, (await ctx.params).id),
)
