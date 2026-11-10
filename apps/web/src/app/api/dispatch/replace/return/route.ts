import { handle } from '@/server/http'
import { returnLoaderController } from '@/server/modules/replacements/replacements.controller'

export const dynamic = 'force-dynamic'
/** POST /api/dispatch/replace/return { breakdownId }: kembalikan excavator asli ke fleetnya. */
export const POST = handle(returnLoaderController)
