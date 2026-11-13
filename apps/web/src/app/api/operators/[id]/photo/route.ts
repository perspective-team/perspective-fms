import { handle } from '@/server/http'
import {
  deletePhotoController,
  photoController,
  putPhotoController,
} from '@/server/modules/operators/operators.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: RouteContext<'/api/operators/[id]/photo'>) =>
  photoController((await ctx.params).id),
)
export const PUT = handle(async (req: Request, ctx: RouteContext<'/api/operators/[id]/photo'>) =>
  putPhotoController(req, (await ctx.params).id),
)
export const DELETE = handle(async (_req: Request, ctx: RouteContext<'/api/operators/[id]/photo'>) =>
  deletePhotoController((await ctx.params).id),
)
