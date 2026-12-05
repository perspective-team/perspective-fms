import { handle } from '@/server/http'
import { deactivateController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/site/basemaps/[id]/deactivate'>) =>
  deactivateController((await ctx.params).id),
)
