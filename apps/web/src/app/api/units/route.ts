import { handle } from '@/server/http'
import { listUnitsController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(listUnitsController)
