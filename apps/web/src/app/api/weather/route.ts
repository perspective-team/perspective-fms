import { handle } from '@/server/http'
import { setController, stateController } from '@/server/modules/weather/weather.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(stateController)
export const POST = handle(setController)
