import { handle } from '@/server/http'
import { overviewController, saveController } from '@/server/modules/shifts/shifts.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(overviewController)
export const POST = handle(saveController)
