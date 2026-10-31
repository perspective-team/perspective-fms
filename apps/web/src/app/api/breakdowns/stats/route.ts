import { handle } from '@/server/http'
import { breakdownStatsController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(breakdownStatsController)
