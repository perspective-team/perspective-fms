import { handle } from '@/server/http'
import { brandFileController } from '@/server/modules/brand/brand.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ file: string }> }) =>
  brandFileController((await ctx.params).file),
)
