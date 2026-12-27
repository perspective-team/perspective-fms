import { handle } from '@/server/http'
import { correctController } from '@/server/modules/cutover/cutover.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(correctController)
