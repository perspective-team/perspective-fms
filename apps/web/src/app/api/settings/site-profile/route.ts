import { handle } from '@/server/http'
import { getController, switchController } from '@/server/modules/site-profile/site-profile.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(getController)
export const POST = handle(switchController)
