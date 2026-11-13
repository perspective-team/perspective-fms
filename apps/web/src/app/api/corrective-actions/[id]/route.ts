import { handle } from '@/server/http'
import { updateController } from '@/server/modules/corrective-actions/corrective-actions.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/corrective-actions/[id]'>) =>
  updateController(req, (await ctx.params).id),
)
