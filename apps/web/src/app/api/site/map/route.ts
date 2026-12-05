import { handle } from '@/server/http'
import { siteMapController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(siteMapController)
