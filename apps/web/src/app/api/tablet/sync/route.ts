import { handle } from '@/server/http'
import { syncController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(syncController)
