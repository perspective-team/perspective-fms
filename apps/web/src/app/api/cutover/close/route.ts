import { handle } from '@/server/http'
import { closeController } from '@/server/modules/cutover/cutover.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(closeController)
