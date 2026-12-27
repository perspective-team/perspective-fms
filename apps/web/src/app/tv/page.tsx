import { TvWall } from '@/components/tv/tv-wall'
import { localized } from '@/lib/i18n'
import { pageAccount } from '@/server/auth/session'
import { applyRequestLocale, pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Sites overview')))
export const dynamic = 'force-dynamic'

/** Sites overview untuk TV control room. Di luar `(core)`: tanpa bar atas dan sidebar. */
export default async function TvPage() {
  await applyRequestLocale()
  await pageAccount()
  return <TvWall />
}
