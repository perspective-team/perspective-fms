import { handle } from '@/server/http'
import { boardController, createController } from '@/server/modules/breakdowns/breakdowns.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(boardController)
export const POST = handle(createController)
