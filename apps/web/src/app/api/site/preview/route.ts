import { handle } from '@/server/http'
import { previewController } from '@/server/modules/site-map/preview.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(previewController)
