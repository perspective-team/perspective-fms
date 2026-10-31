import { handle } from '@/server/http'
import { previewController } from '@/server/modules/dispatch/dispatch.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(previewController)
