import { handleGlobal } from '@/server/http'
import { grantController } from '@/server/modules/users/users.controller'

export const PUT = handleGlobal(async (req: Request, ctx: RouteContext<'/api/users/[id]/sites/[siteId]'>) => {
  const { id, siteId } = await ctx.params
  return grantController(req, id, siteId)
})
