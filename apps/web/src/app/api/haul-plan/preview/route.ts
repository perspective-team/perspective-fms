import { handle } from '@/server/http'
import { previewController } from '@/server/modules/haul-plan/haul-plan.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(previewController)
