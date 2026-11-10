import { handle } from '@/server/http'
import { delayCodeCrud, delayCodesController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(delayCodesController)
export const POST = handle(delayCodeCrud.create)
