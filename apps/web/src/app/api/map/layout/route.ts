import { handle } from '@/server/http'
import { layoutController } from '@/server/modules/site-profile/site-profile.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(layoutController)
