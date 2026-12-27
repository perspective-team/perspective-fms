import 'server-only'
import { WEATHER_CONDITIONS } from '@fms/shared'
import { z } from 'zod'
import { requireAccess } from '../../auth/guard'
import { requireUser } from '../../auth/session'
import { env } from '../../env'
import { Errors, ok, parseJson } from '../../http'
import * as service from './demo.service'

function enabled() {
  if (!env().DEMO_PANEL_ENABLED) throw Errors.notFound('Demo Panel')
}

/** Daftar skenario: endpoint demo aktif (DEMO_PANEL_ENABLED=true) dan pengguna login. */
async function guard() {
  enabled()
  return requireUser()
}

/**
 * Aksi yang mengubah keadaan (skenario, kecepatan, cuaca, reset): butuh hak akses Dispatch, role yang
 * menjalankan demo (dispatcher, admin, admin pusat, developer). Role lain cuma melihat.
 */
async function guardAction() {
  enabled()
  return requireAccess('dispatch')
}

export async function scenariosController() {
  await guard()
  return ok(service.scenarios())
}

export async function runController(rawId: string) {
  const u = await guardAction()
  const id = z
    .string()
    .regex(/^SCN-\d{2}$/)
    .parse(rawId)
  return ok(await service.run(id, u.userId))
}

export async function speedController(req: Request) {
  await guardAction()
  const b = await parseJson(
    req,
    z.object({ speed: z.number().min(0.25).max(60).optional(), paused: z.boolean().optional() }),
  )
  return ok(await service.speed(b))
}

export async function weatherController(req: Request) {
  const u = await guardAction()
  const b = await parseJson(req, z.object({ condition: z.enum(WEATHER_CONDITIONS) }))
  return ok(await service.weather(b.condition, u.userId))
}

export async function resetController() {
  const u = await guardAction()
  return ok(await service.reset(u.userId))
}
