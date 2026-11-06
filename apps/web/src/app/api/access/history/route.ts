import { handle } from '@/server/http'
import { historyController } from '@/server/modules/access/access.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(historyController)
