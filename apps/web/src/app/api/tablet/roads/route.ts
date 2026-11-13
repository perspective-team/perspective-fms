import { handle } from '@/server/http'
import { tabletListController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(tabletListController)
