import { handle } from '@/server/http'
import { listController } from '@/server/modules/operators/operators.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(listController)
