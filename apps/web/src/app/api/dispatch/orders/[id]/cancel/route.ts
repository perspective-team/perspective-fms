import { handle } from '@/server/http'
import { cancelOrderController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
/** POST /api/dispatch/orders/:id/cancel (Batalkan Next to dump/load yang belum berlaku) */
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/dispatch/orders/[id]/cancel'>) => {
  const { id } = await ctx.params
  return cancelOrderController(id)
})
