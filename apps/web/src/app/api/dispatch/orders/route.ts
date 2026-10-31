import { handle } from '@/server/http'
import { boardController, createOrderController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(boardController)
export const POST = handle(createOrderController)
