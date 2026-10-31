import { handle } from '@/server/http'
import { weatherController } from '@/server/modules/demo/demo.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(weatherController)
