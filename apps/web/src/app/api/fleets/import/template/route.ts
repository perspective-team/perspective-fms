import { handle } from '@/server/http'
import { importTemplateController } from '@/server/modules/fleets/fleets.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(importTemplateController)
