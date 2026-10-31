import { handle, ok } from '@/server/http'
import { ackFromTablet } from '@/server/modules/dispatch/dispatch.service'
import { idSchema } from '@/server/modules/dispatch/dispatch.schema'
import { requireTablet } from '@/server/modules/tablet/tablet.service'

export const dynamic = 'force-dynamic'
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/tablet/orders/[id]/ack'>) => {
  const t = await requireTablet()
  const id = idSchema.parse((await ctx.params).id)
  return ok(await ackFromTablet(id, t.unitId, t.operatorId))
})
