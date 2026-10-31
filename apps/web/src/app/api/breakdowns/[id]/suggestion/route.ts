import { handle } from '@/server/http'
import { suggestionController } from '@/server/modules/breakdowns/breakdowns.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: RouteContext<'/api/breakdowns/[id]/suggestion'>) =>
  suggestionController((await ctx.params).id),
)
