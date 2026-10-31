import { handle } from '@/server/http'
import { detailController } from '@/server/modules/alerts/alerts.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: RouteContext<'/api/alerts/[id]'>) =>
  detailController((await ctx.params).id),
)
