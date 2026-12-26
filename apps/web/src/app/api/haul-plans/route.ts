import { handle } from '@/server/http'
import { listController, saveController } from '@/server/modules/haul-plans/haul-plans.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(listController)
export const POST = handle(saveController)
