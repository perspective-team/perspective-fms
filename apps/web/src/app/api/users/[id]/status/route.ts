import { handleGlobal } from '@/server/http'
import { statusController } from '@/server/modules/users/users.controller'

export const PUT = handleGlobal(async (req: Request, ctx: RouteContext<'/api/users/[id]/status'>) =>
  statusController(req, (await ctx.params).id),
)
