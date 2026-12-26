import { SitesView } from '@/components/sites/sites-view'
import { localized } from '@/lib/i18n'
import { pageAccount } from '@/server/auth/session'
import { applyRequestLocale, pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Semua site')))

export default async function SitesPage() {
  await applyRequestLocale()
  await pageAccount()
  return <SitesView />
}
