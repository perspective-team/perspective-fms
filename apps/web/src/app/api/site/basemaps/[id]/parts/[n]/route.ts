import { handle } from '@/server/http'
import { partController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const PUT = handle(async (req: Request, ctx: RouteContext<'/api/site/basemaps/[id]/parts/[n]'>) => {
  const { id, n } = await ctx.params
  return partController(req, id, n)
})
