import { handle } from '@/server/http'
import { overviewController } from '@/server/modules/cutover/cutover.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(overviewController)
