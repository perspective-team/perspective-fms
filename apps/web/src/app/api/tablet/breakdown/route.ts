import { handle } from '@/server/http'
import { breakdownController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(breakdownController)
