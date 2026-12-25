import { handle } from '@/server/http'
import { getController, saveController } from '@/server/modules/settings/fleet-limit.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(getController)
export const PUT = handle(saveController)
