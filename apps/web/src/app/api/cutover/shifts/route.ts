import { handle } from '@/server/http'
import { shiftsController } from '@/server/modules/cutover/cutover.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(shiftsController)
