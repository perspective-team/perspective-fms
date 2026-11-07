import { handle } from '@/server/http'
import { removeController, updateController } from '@/server/modules/materials/materials.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/materials/[code]'>) =>
  updateController(req, (await ctx.params).code),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/materials/[code]'>) =>
  removeController((await ctx.params).code),
)
