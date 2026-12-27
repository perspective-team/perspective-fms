import { handle } from '@/server/http'
import { deleteRoleController, updateRoleController } from '@/server/modules/access/access.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/access/roles/[id]'>) =>
  updateRoleController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/access/roles/[id]'>) =>
  deleteRoleController((await ctx.params).id),
)
