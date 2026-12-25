import { handle } from '@/server/http'
import { saveController, yearController } from '@/server/modules/haul-plan/haul-plan.controller'

export const dynamic = 'force-dynamic'
/** GET /api/haul-plan?type=internal|external&year= | POST simpan hasil pratinjau */
export const GET = handle(yearController)
export const POST = handle(saveController)
