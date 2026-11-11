import { handle } from '@/server/http'
import { tabController } from '@/server/modules/units/units.controller'

const controller = tabController('performance')

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/performance'>) =>
  controller(req, (await ctx.params).id),
)
