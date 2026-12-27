import { TvWall } from '@/components/tv/tv-wall'
import { localized } from '@/lib/i18n'
import { pageAccount } from '@/server/auth/session'
import { applyRequestLocale, pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Layar TV')))
export const dynamic = 'force-dynamic'

/** Layar TV control room. Di luar `(core)`: tanpa bar atas dan sidebar. */
export default async function TvPage() {
  await applyRequestLocale()
  await pageAccount()
  return <TvWall />
}
