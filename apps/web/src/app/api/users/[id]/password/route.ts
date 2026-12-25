import { handleGlobal } from '@/server/http'
import { passwordController } from '@/server/modules/users/users.controller'

export const POST = handleGlobal(async (_req: Request, ctx: RouteContext<'/api/users/[id]/password'>) =>
  passwordController((await ctx.params).id),
)
