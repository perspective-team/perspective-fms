import { handle } from '@/server/http'
import { tabletQrController } from '@/server/modules/p2h/p2h.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(tabletQrController)
