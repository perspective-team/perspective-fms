import { handle } from '@/server/http'
import { createController, listController } from '@/server/modules/geofences/geofences.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(listController)
export const POST = handle(createController)
