import { handleGlobal } from '@/server/http'
import { loginController } from '@/server/modules/auth/auth.controller'

export const POST = handleGlobal(loginController)
