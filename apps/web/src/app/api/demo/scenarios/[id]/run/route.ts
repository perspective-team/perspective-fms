import { handle } from '@/server/http'
import { runController } from '@/server/modules/demo/demo.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/demo/scenarios/[id]/run'>) =>
  runController((await ctx.params).id),
)
