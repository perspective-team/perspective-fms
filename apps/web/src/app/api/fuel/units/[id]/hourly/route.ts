import { handle } from '@/server/http'
import { fuelHourlyController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/fuel/units/[id]/hourly'>) =>
  fuelHourlyController(req, (await ctx.params).id),
)
