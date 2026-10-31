import { handle } from '@/server/http'
import { geofencesController } from '@/server/modules/site/site.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(geofencesController)
