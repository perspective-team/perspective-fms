import { handle } from '@/server/http'
import { operatorDetailController } from '@/server/modules/attendance/attendance.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/attendance/operator/[id]'>) =>
  operatorDetailController(req, (await ctx.params).id),
)
