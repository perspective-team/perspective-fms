import { handle } from '@/server/http'
import { messagesController, sendController } from '@/server/modules/chat/chat.controller'

export const dynamic = 'force-dynamic'
type Ctx = RouteContext<'/api/conversations/[id]/messages'>
export const GET = handle(async (_req: Request, ctx: Ctx) => messagesController((await ctx.params).id))
export const POST = handle(async (req: Request, ctx: Ctx) => sendController(req, (await ctx.params).id))
