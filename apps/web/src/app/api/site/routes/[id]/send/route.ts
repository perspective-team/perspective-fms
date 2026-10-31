import { handle } from '@/server/http'
import { sendController } from '@/server/modules/routes/routes.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/site/routes/[id]/send'>) =>
  sendController(req, (await ctx.params).id),
)
