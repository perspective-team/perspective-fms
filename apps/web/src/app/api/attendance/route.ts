import { handle } from '@/server/http'
import { attendanceController } from '@/server/modules/attendance/attendance.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(attendanceController)
