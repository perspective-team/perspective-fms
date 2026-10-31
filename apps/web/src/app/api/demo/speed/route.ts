import { handle } from '@/server/http'
import { speedController } from '@/server/modules/demo/demo.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(speedController)
