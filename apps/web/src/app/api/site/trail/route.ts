import { handle } from '@/server/http'
import { trailController } from '@/server/modules/site/site.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(trailController)
