import { handle } from '@/server/http'
import { broadcastController } from '@/server/modules/chat/chat.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(broadcastController)
