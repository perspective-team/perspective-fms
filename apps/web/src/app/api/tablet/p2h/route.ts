import { handle } from '@/server/http'
import { p2hController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(p2hController)
