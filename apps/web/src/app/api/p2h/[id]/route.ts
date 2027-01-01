import { handle } from '@/server/http'
import { detailController } from '@/server/modules/p2h/p2h.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  detailController((await params).id),
)
