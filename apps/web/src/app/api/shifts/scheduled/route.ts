import { handle } from '@/server/http'
import { cancelController } from '@/server/modules/shifts/shifts.controller'

export const dynamic = 'force-dynamic'
export const DELETE = handle(cancelController)
