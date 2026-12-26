import { handle } from '@/server/http'
import { previewController } from '@/server/modules/haul-plans/haul-plans.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(previewController)
