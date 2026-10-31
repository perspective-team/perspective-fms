import { handle } from '@/server/http'
import { resetController } from '@/server/modules/demo/demo.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(resetController)
