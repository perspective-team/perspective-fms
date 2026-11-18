import { handle } from '@/server/http'
import { photoController } from '@/server/modules/tablet/tablet.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(photoController)
