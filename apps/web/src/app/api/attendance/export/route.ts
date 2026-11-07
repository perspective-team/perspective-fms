import { handle } from '@/server/http'
import { exportController } from '@/server/modules/attendance/attendance.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(exportController)
