import { handle } from '@/server/http'
import { removeController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/site/basemaps/[id]'>) =>
  removeController((await ctx.params).id),
)
