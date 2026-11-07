import { handle } from '@/server/http'
import { startWorkController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(startWorkController)
