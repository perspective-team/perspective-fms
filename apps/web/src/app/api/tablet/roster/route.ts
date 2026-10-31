import { handle } from '@/server/http'
import { rosterController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(rosterController)
