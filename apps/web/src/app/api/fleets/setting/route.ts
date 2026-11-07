import { handle } from '@/server/http'
import { settingController } from '@/server/modules/fleets/fleets.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(settingController)
