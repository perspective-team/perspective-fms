import { handleGlobal } from '@/server/http'
import { globalRoleController } from '@/server/modules/users/users.controller'

export const PUT = handleGlobal(async (req: Request, ctx: RouteContext<'/api/users/[id]/global-role'>) =>
  globalRoleController(req, (await ctx.params).id),
)
