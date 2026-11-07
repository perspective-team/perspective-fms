import { handle } from '@/server/http'
import { replaceController } from '@/server/modules/replacements/replacements.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(replaceController)
