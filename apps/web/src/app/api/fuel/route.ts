import { handle } from '@/server/http'
import { fuelController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(fuelController)
