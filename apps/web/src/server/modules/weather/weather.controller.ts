import 'server-only'
import { WEATHER_CONDITIONS } from '@fms/shared'
import { z } from 'zod'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import * as service from './weather.service'

/** GET /api/weather: semua pengguna control room boleh melihat. */
export async function stateController() {
  await requireAccess()
  return ok(await service.state())
}

/** POST /api/weather: dispatcher mencatat Hujan/Cerah, butuh hak akses Dispatch. */
export async function setController(req: Request) {
  const u = await requireAccess('dispatch')
  const b = await parseJson(req, z.object({ condition: z.enum(WEATHER_CONDITIONS) }))
  return ok(await service.setWeather(b.condition, u.userId))
}
