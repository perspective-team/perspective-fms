import { handle } from '@/server/http'
import { boardController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(boardController)
