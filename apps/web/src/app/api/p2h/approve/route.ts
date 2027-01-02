import { handle } from '@/server/http'
import { approveController } from '@/server/modules/p2h/p2h.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(approveController)
