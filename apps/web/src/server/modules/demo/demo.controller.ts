import 'server-only'
import { WEATHER_CONDITIONS } from '@fms/shared'
import { z } from 'zod'
import { requireUser } from '../../auth/session'
import { env } from '../../env'
import { Errors, ok, parseJson } from '../../http'
import * as service from './demo.service'

/** Endpoint demo hanya aktif kalau DEMO_PANEL_ENABLED=true, dan hanya untuk pengguna yang login. */
async function guard() {
  if (!env().DEMO_PANEL_ENABLED) throw Errors.notFound('Demo Panel')
  return requireUser()
}

export async function scenariosController() {
  await guard()
  return ok(service.scenarios())
}

export async function runController(rawId: string) {
  const u = await guard()
  const id = z
    .string()
    .regex(/^SCN-\d{2}$/)
    .parse(rawId)
  return ok(await service.run(id, u.userId))
}

export async function speedController(req: Request) {
  await guard()
  const b = await parseJson(
    req,
    z.object({ speed: z.number().min(0.25).max(60).optional(), paused: z.boolean().optional() }),
  )
  return ok(await service.speed(b))
}

export async function weatherController(req: Request) {
  const u = await guard()
  const b = await parseJson(req, z.object({ condition: z.enum(WEATHER_CONDITIONS) }))
  return ok(await service.weather(b.condition, u.userId))
}

export async function resetController() {
  const u = await guard()
  return ok(await service.reset(u.userId))
}
