import { handleGlobal } from '@/server/http'
import { createController, listController } from '@/server/modules/users/users.controller'

export const dynamic = 'force-dynamic'
export const GET = handleGlobal(listController)
export const POST = handleGlobal(createController)
