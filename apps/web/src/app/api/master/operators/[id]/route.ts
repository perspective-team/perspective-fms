import { handle } from '@/server/http'
import { operatorCrud } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/master/operators/[id]'>) =>
  operatorCrud.update(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/master/operators/[id]'>) =>
  operatorCrud.remove((await ctx.params).id),
)
