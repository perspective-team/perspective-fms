import { handle } from '@/server/http'
import { getController, saveController } from '@/server/modules/access/access.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(getController)
export const PUT = handle(saveController)
