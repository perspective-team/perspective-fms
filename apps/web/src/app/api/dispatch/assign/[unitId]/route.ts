import { handle } from '@/server/http'
import { unitAssignController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
/** GET /api/dispatch/assign/:unitId (penugasan dump truck + pilihan dialog Assign) */
export const GET = handle(async (_req: Request, ctx: RouteContext<'/api/dispatch/assign/[unitId]'>) => {
  const { unitId } = await ctx.params
  return unitAssignController(unitId)
})
