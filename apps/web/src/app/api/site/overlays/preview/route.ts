import { handle } from '@/server/http'
import { previewController } from '@/server/modules/site-map/overlay.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(previewController)
