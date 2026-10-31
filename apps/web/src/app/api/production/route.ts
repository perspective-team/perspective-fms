import { handle } from '@/server/http'
import { productionController } from '@/server/modules/reports/reports.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(productionController)
