import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { breakdownIdSchema, createBreakdownSchema, updateBreakdownSchema } from './breakdowns.schema'
import * as service from './breakdowns.service'

export async function boardController() {
  await requireAccess('maintenance', 'live', 'alerts')
  return ok(await service.board())
}

export async function createController(req: Request) {
  const user = await requireAccess('maintenance', 'dispatch')
  return ok(await service.create(await parseJson(req, createBreakdownSchema), user.userId), 201)
}

export async function updateController(req: Request, rawId: string) {
  const user = await requireAccess('maintenance', 'dispatch')
  const id = breakdownIdSchema.parse(rawId)
  return ok(await service.update(id, await parseJson(req, updateBreakdownSchema), user.userId))
}

export async function suggestionController(rawId: string) {
  await requireAccess('maintenance', 'dispatch')
  return ok(await service.mechanicSuggestion(breakdownIdSchema.parse(rawId)))
}
