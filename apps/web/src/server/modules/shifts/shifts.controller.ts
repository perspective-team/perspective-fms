import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { saveShiftChangeSchema, shiftChangeSchema } from './shifts.schema'
import * as service from './shifts.service'

/** GET /api/site/shift-schedule: jadwal aktif untuk browser, cukup login. */
export async function clientScheduleController() {
  await requireAccess()
  return ok(await service.clientSchedule())
}

export async function overviewController() {
  await requireAccess('shifts')
  return ok(await service.overview())
}

export async function previewController(req: Request) {
  await requireAccess('shifts')
  return ok(await service.preview(await parseJson(req, shiftChangeSchema)))
}

export async function saveController(req: Request) {
  const user = await requireAccess('shifts')
  return ok(await service.save(await parseJson(req, saveShiftChangeSchema), user.userId))
}

export async function cancelController() {
  const user = await requireAccess('shifts')
  return ok(await service.cancelScheduled(user.userId))
}
