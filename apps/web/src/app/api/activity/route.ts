import { handle } from '@/server/http'
import { activityController } from '@/server/modules/activity/activity.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(activityController)
