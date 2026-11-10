import { handle } from '@/server/http'
import { unitCrud } from '@/server/modules/master/master.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(unitCrud.create)
