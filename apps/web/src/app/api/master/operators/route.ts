import { handle } from '@/server/http'
import { operatorCrud, operatorsController } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(operatorsController)
export const POST = handle(operatorCrud.create)
