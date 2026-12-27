import 'server-only'
import { loadQuickLogin, type QuickLogin, setQuickLogin } from '@fms/db'
import { core } from '../../core-db'

export function get(): Promise<QuickLogin> {
  return loadQuickLogin(core())
}

export async function save(enabled: boolean, actor: string): Promise<QuickLogin> {
  await setQuickLogin(core(), enabled, actor)
  return get()
}
