import { handle } from '@/server/http'
import { exportController } from '@/server/modules/haul-plan/haul-plan.controller'

export const dynamic = 'force-dynamic'
/** GET /api/haul-plan/export?type=&year=&format=xlsx|csv */
export const GET = handle(exportController)
