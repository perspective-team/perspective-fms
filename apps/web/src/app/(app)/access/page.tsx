import { canManageRoles } from '@fms/domain'
import { AccessView } from '@/components/access/access-view'
import { SettingsNav } from '@/components/settings/settings-nav'
import { localized } from '@/lib/i18n'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Hak akses')))

export default async function AccessPage() {
  const { user } = await enterSite()
  return <AccessView nav={<SettingsNav />} canEdit={canManageRoles(user.role)} />
}
