import { handle } from '@/server/http'
import { staCreateController, staListController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(staListController)
export const POST = handle(staCreateController)
