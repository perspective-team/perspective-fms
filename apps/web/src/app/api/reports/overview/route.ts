import { handle } from '@/server/http'
import { overviewController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(overviewController)
