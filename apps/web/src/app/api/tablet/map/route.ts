import { handle } from '@/server/http'
import { tabletSiteMapController } from '@/server/modules/site-map/basemap.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(tabletSiteMapController)
