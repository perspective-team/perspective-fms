import { handle } from '@/server/http'
import { siteFileController } from '@/server/modules/site-profile/site-profile.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ file: string }> }) =>
  siteFileController((await ctx.params).file),
)
