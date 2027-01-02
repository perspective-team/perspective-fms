import { handle } from '@/server/http'
import { rejectController } from '@/server/modules/p2h/p2h.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  rejectController(req, (await params).id),
)
