import { handle } from '@/server/http'
import { previewController } from '@/server/modules/fleets/fleets.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(previewController)
