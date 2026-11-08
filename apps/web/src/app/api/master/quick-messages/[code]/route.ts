import { handle } from '@/server/http'
import { quickMessageCrud } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const PATCH = handle(async (req: Request, ctx: RouteContext<'/api/master/quick-messages/[code]'>) =>
  quickMessageCrud.update(req, (await ctx.params).code),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/master/quick-messages/[code]'>) =>
  quickMessageCrud.remove((await ctx.params).code),
)
