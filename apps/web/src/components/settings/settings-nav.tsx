import { menuFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'
import { env } from '@/server/env'
import { applyRequestSite } from '@/server/site-context'
import { SettingsTabs } from './settings-tabs'

/** Tab Pengaturan sesuai menu yang boleh dibuka role ini (dirender di server, dipakai /settings, /shifts, /access). */
export async function SettingsNav() {
  await applyRequestSite()
  const user = await currentUser()
  if (!user) return null
  const keys = menuFor(await getRoleAccess(), user.role).map((m) => m.key)
  return <SettingsTabs keys={keys} demo={env().DEMO_PANEL_ENABLED} />
}
