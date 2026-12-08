import { handle } from '@/server/http'
import { createNodeController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(createNodeController)
