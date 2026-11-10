import { handle } from '@/server/http'
import { createController } from '@/server/modules/fleets/fleets.controller'
import { fleetsController } from '@/server/modules/site/site.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(fleetsController)
export const POST = handle(createController)
