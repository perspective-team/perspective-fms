import { handle } from '@/server/http'
import { createRoleController } from '@/server/modules/access/access.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(createRoleController)
