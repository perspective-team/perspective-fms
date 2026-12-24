import { canManageRoles } from '@fms/domain'
import { AccessView } from '@/components/access/access-view'
import { SettingsNav } from '@/components/settings/settings-nav'
import { localized } from '@/lib/i18n'
import { currentUser } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = localized(localized(pageTitle('Hak akses')))

export default async function AccessPage() {
  await applyRequestSite()
  const user = await currentUser()
  return <AccessView nav={<SettingsNav />} canEdit={user !== null && canManageRoles(user.role)} />
}
