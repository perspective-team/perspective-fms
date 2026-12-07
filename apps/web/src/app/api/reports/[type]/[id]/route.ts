import { handle } from '@/server/http'
import { reportDetailController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
/** GET /api/reports/p2h/:sessionId (rincian P2H satu sesi; jenis laporan lain belum punya rincian) */
export const GET = handle(async (req: Request, ctx: RouteContext<'/api/reports/[type]/[id]'>) => {
  const { type, id } = await ctx.params
  return reportDetailController(req, type, id)
})
