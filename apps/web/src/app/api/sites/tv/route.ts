import { handleGlobal } from '@/server/http'
import { tvController } from '@/server/modules/sites/sites.controller'

export const dynamic = 'force-dynamic'
export const GET = handleGlobal(tvController)
