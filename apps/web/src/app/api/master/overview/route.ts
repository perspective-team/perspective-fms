import { handle } from '@/server/http'
import { masterOverviewController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(masterOverviewController)
