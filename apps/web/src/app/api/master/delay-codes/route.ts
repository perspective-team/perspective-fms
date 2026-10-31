import { handle } from '@/server/http'
import { delayCodesController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(delayCodesController)
