import 'server-only'
import { isReadOnlyRole } from '@fms/domain'
import { renewSession, requireAccountSites } from '../../auth/session'
import { ok } from '../../http'
import * as service from './sites.service'
import { wall } from './tv.service'

export async function listController() {
  const { sites } = await requireAccountSites()
  return ok({ sites: await service.overview(sites) })
}

export async function tvController() {
  const { account, sites } = await requireAccountSites()
  // TV menyala terus: akun yang cuma bisa melihat tidak keluar sendiri tiap 13 jam. Akun lain tetap ikut batas biasa.
  if (!account.globalRole && sites.length > 0 && sites.every((s) => isReadOnlyRole(s.roleId)))
    await renewSession()
  return ok({ sites: await wall(sites) })
}
