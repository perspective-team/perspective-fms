import { handle } from '@/server/http'
import { readController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(readController)
