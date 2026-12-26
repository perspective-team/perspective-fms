import { UNIT_ID_RE as UNIT_ID } from '@fms/shared'
import { LiveView } from '@/components/live/live-view'
import { localized } from '@/lib/i18n'
import { currentKeys } from '@/server/auth/access'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'
import { hasHaulGroups } from '@/server/modules/reports/reports.service'

export const generateMetadata = localized(localized(pageTitle('Site Monitor')))

export default async function LivePage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  await enterSite()
  const { unit } = await searchParams
  const keys = await currentKeys()
  return (
    <LiveView
      initialUnit={unit && UNIT_ID.test(unit) ? unit : null}
      split={await hasHaulGroups()}
      canUnits={keys.includes('units')}
      access={{
        dispatch: keys.includes('dispatch'),
        cutover: keys.includes('cutover'),
        maintenance: keys.includes('maintenance'),
      }}
    />
  )
}
