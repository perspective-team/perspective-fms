import { toErrorResponse } from '@/server/http'
import { requestLocale, runWithLocale } from '@/server/i18n'
import { tileController } from '@/server/modules/site-map/basemap.controller'
import { requestSite, runWithSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'
// tanpa `handle()`: jalur panas (ratusan tile per layar), tanpa sinkron jadwal shift/zona waktu ke DB
export async function GET(req: Request, ctx: RouteContext<'/api/map/tiles/[id]/[z]/[x]/[y]'>) {
  try {
    const params = await ctx.params
    return await runWithSite(await requestSite(), () => tileController(req, params))
  } catch (err) {
    return runWithLocale(await requestLocale(), () => toErrorResponse(err))
  }
}
