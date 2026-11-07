import { handle } from '@/server/http'
import { clientScheduleController } from '@/server/modules/shifts/shifts.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(clientScheduleController)
