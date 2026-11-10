import { handle } from '@/server/http'
import { replacementsController } from '@/server/modules/replacements/replacements.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(replacementsController)
