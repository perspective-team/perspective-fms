import { handle } from '@/server/http'
import { delayCodeCrud } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/master/delay-codes/[code]'>) =>
  delayCodeCrud.update(req, (await ctx.params).code),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/master/delay-codes/[code]'>) =>
  delayCodeCrud.remove((await ctx.params).code),
)
