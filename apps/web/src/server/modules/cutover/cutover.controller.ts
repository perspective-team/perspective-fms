import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { correctionSchema, reopenSchema, shiftSchema, unitShiftSchema } from './cutover.schema'
import * as service from './cutover.service'

const query = (req: Request) => Object.fromEntries(new URL(req.url).searchParams)

export async function shiftsController() {
  const user = await requireAccess('cutover')
  return ok({ shifts: await service.listShifts(), canReopen: service.canReopen(user.role) })
}

export async function overviewController(req: Request) {
  await requireAccess('cutover')
  return ok(await service.overview(shiftSchema.parse(query(req))))
}

export async function statesController(req: Request) {
  await requireAccess('cutover')
  const { unitId, ...key } = unitShiftSchema.parse(query(req))
  return ok(await service.unitStates(key, unitId))
}

export async function tripsController(req: Request) {
  await requireAccess('cutover')
  const { unitId, ...key } = unitShiftSchema.parse(query(req))
  return ok(await service.unitTrips(key, unitId))
}

export async function correctController(req: Request) {
  const user = await requireAccess('cutover')
  return ok(await service.correct(await parseJson(req, correctionSchema), user.userId))
}

export async function closeController(req: Request) {
  const user = await requireAccess('cutover')
  return ok(await service.close(await parseJson(req, shiftSchema), user.userId))
}

export async function reopenController(req: Request) {
  const user = await requireAccess('cutover')
  return ok(await service.reopen(await parseJson(req, reopenSchema), user))
}
