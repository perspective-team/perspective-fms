import { handle } from '@/server/http'
import { rebuildController } from '@/server/modules/geofences/geofences.controller'

export const dynamic = 'force-dynamic'
/** Buat ulang kotak destination area kerja dari jalan masuk. */
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/site/geofences/[id]/destination'>) =>
  rebuildController((await ctx.params).id),
)
