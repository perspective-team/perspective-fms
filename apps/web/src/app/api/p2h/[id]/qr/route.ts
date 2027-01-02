import { handle } from '@/server/http'
import { qrController } from '@/server/modules/p2h/p2h.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  qrController(req, (await params).id),
)
