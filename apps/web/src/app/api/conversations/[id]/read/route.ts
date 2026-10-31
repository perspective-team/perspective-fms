import { handle } from '@/server/http'
import { readController } from '@/server/modules/chat/chat.controller'

export const dynamic = 'force-dynamic'
export const POST = handle(async (_req: Request, ctx: RouteContext<'/api/conversations/[id]/read'>) =>
  readController((await ctx.params).id),
)
