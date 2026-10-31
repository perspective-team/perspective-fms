import { handle } from '@/server/http'
import { meController } from '@/server/modules/auth/auth.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(meController)
