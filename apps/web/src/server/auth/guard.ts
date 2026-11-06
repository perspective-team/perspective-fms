import 'server-only'
import { canAccess } from '@fms/domain'
import type { AccessKey } from '@fms/shared'
import { Errors } from '../http'
import { roleAccess } from './access'
import { type ControlSession, requireUser } from './session'

/** Wajib login + punya akses ke salah satu kunci menu. Dipakai controller API. */
export async function requireAccess(...accessKeys: AccessKey[]): Promise<ControlSession> {
  const user = await requireUser()
  const access = roleAccess()
  if (accessKeys.length > 0 && !accessKeys.some((k) => canAccess(access, user.role, k))) {
    throw Errors.forbidden()
  }
  return user
}
