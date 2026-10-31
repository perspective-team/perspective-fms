import { handle } from '@/server/http'
import { unitStatsController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: RouteContext<'/api/units/[id]'>) =>
  unitStatsController((await ctx.params).id),
)
