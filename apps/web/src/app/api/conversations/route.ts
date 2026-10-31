import { handle } from '@/server/http'
import { conversationsController } from '@/server/modules/chat/chat.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(conversationsController)
