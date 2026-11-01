import { tr } from '@/lib/i18n'
import { handle } from '@/server/http'
import { fleetActiveController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
/** POST /api/fleets/:id/(activate|deactivate) */
export const POST = handle(async (req: Request, ctx: RouteContext<'/api/fleets/[id]/[action]'>) => {
  const { id, action } = await ctx.params
  if (action !== 'activate' && action !== 'deactivate') {
    const { Errors } = await import('@/server/http')
    throw Errors.notFound(tr('Aksi fleet'))
  }
  return fleetActiveController(req, id, action)
})
