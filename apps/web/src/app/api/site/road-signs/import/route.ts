import { handle } from '@/server/http'
import { dxfImportController } from '@/server/modules/roads/roads.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(dxfImportController)
