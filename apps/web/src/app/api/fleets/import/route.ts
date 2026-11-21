import { handle } from '@/server/http'
import { importController } from '@/server/modules/fleets/fleets.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(importController)
