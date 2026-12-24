import { handleGlobal } from '@/server/http'
import { passwordController } from '@/server/modules/auth/auth.controller'

export const POST = handleGlobal(passwordController)
