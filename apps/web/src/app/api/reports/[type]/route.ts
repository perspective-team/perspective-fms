import { handle } from '@/server/http'
import { reportController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
/** GET /api/reports/:type?period=...&format=json|xlsx */
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/reports/[type]'>) =>
  reportController(req, (await ctx.params).type),
)
