import { handle } from '@/server/http'
import { siteFileController } from '@/server/modules/site-profile/site-profile.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (req: Request, ctx: { params: Promise<{ file: string }> }) =>
  siteFileController(req, (await ctx.params).file),
)
