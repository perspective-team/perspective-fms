import { UNIT_ID_RE as UNIT_ID } from '@fms/shared'
import { LiveView } from '@/components/live/live-view'
import { localized } from '@/lib/i18n'
import { currentKeys } from '@/server/auth/access'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Site Monitor')))

export default async function LivePage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  await enterSite()
  const { unit } = await searchParams
  const canUnits = (await currentKeys()).includes('units')
  return <LiveView initialUnit={unit && UNIT_ID.test(unit) ? unit : null} canUnits={canUnits} />
}
