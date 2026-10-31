import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { fleets } from './site.repository'

export async function fleetsController() {
  await requireAccess()
  return ok(await fleets())
}
