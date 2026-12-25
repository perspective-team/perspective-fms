import { handle } from '@/server/http'
import { tripsController } from '@/server/modules/cutover/cutover.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(tripsController)
