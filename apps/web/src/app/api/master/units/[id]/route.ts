import { handle } from '@/server/http'
import { unitCrud } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/master/units/[id]'>) =>
  unitCrud.update(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/master/units/[id]'>) =>
  unitCrud.remove((await ctx.params).id),
)
