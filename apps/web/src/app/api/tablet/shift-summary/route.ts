import { handle } from '@/server/http'
import { shiftSummaryController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(shiftSummaryController)
