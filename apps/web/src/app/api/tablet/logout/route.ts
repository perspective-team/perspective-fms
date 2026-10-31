import { handle } from '@/server/http'
import { logoutController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(logoutController)
