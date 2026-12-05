import { handle } from '@/server/http'
import { completeController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/site/basemaps/[id]/complete'>) =>
  completeController((await ctx.params).id),
)
