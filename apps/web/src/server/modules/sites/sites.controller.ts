import 'server-only'
import { requireAccess } from '../../auth/session'
import { ok } from '../../http'
import * as service from './sites.service'

export async function listController() {
  const { sites } = await requireAccess()
  return ok({ sites: await service.overview(sites) })
}
