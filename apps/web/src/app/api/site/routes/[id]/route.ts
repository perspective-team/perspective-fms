import { handle } from '@/server/http'
import { removeController } from '@/server/modules/routes/routes.controller'

export const dynamic = 'force-dynamic'
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/site/routes/[id]'>) =>
  removeController((await ctx.params).id),
)
