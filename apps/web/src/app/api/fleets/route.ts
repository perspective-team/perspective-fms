import { handle } from '@/server/http'
import { fleetsController } from '@/server/modules/site/site.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(fleetsController)
