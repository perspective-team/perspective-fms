import { handle } from '@/server/http'
import { summaryController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async () => summaryController())
