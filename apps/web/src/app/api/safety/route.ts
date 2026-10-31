import { handle } from '@/server/http'
import { safetyController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(safetyController)
