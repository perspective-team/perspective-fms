import { handle } from '@/server/http'
import { unitExportController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/units/[id]/export'>) =>
  unitExportController(req, (await ctx.params).id),
)
