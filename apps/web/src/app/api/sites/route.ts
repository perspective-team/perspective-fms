import { handleGlobal } from '@/server/http'
import { listController } from '@/server/modules/sites/sites.controller'

export const dynamic = 'force-dynamic'
export const GET = handleGlobal(listController)
