import { tileController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
// tanpa `handle()`: jalur panas (ratusan tile per layar), tanpa sinkron jadwal shift/zona waktu ke DB
export async function GET(req: Request, ctx: RouteContext<'/api/map/tiles/[id]/[z]/[x]/[y]'>) {
  return tileController(req, await ctx.params)
}
