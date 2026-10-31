import { handle } from '@/server/http'
import { decideSuggestionController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
/** POST /api/dispatch/suggestions/:id/(approve|reject) */
export const POST = handle(
  async (_req: Request, ctx: RouteContext<'/api/dispatch/suggestions/[id]/[decision]'>) => {
    const { id, decision } = await ctx.params
    return decideSuggestionController(id, decision)
  },
)
