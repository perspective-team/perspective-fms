import { handle } from '@/server/http'
import { exportController } from '@/server/modules/units/units.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(exportController)
