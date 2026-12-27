import { handleGlobal } from '@/server/http'
import { logoutController } from '@/server/modules/auth/auth.controller'

export const POST = handleGlobal(logoutController)
