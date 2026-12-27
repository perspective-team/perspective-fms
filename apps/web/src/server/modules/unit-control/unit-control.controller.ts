import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { idSchema } from '../units/units-export'
import { setHmSchema, setOperatorSchema, setStatusSchema } from './unit-control.schema'
import * as service from './unit-control.service'

export async function statusController(req: Request, rawId: string) {
  const user = await requireAccess('dispatch')
  return ok(
    await service.setStatus(idSchema.parse(rawId), await parseJson(req, setStatusSchema), user.userId),
  )
}

export async function operatorController(req: Request, rawId: string) {
  const user = await requireAccess('dispatch')
  return ok(
    await service.setOperator(idSchema.parse(rawId), await parseJson(req, setOperatorSchema), user.userId),
  )
}

export async function hmController(req: Request, rawId: string) {
  const user = await requireAccess('cutover')
  return ok(await service.setHm(idSchema.parse(rawId), await parseJson(req, setHmSchema), user.userId))
}
