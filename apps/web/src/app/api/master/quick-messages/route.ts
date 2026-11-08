import { handle } from '@/server/http'
import { quickMessageCrud, quickMessagesController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(quickMessagesController)
export const POST = handle(quickMessageCrud.create)
