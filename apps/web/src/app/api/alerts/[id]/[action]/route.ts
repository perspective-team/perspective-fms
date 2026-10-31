import { handle } from '@/server/http'
import { actionController } from '@/server/modules/alerts/alerts.controller'

export const dynamic = 'force-dynamic'
/** POST /api/alerts/:id/(ack|assign|note|resolve|dismiss) */
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/alerts/[id]/[action]'>) => {
  const { id, action } = await ctx.params
  return actionController(req, id, action)
})
