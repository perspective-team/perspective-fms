import 'server-only'
import { requireAccountSites } from '../../auth/session'
import { ok } from '../../http'
import * as service from './sites.service'

export async function listController() {
  const { sites } = await requireAccountSites()
  return ok({ sites: await service.overview(sites) })
}
