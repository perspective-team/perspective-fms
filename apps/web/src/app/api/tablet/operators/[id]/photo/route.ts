import { handle } from '@/server/http'
import { rosterPhotoController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/tablet/operators/[id]/photo'>) =>
  rosterPhotoController(req, (await ctx.params).id),
)
