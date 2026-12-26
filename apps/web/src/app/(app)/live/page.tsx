import { UNIT_ID_RE as UNIT_ID } from '@fms/shared'
import { LiveView } from '@/components/live/live-view'
import { localized } from '@/lib/i18n'
import { currentKeys } from '@/server/auth/access'
import { enterSite } from '@/server/auth/session'
import { pageTitle } from '@/server/i18n'
import { haulTypes } from '@/server/modules/reports/reports.service'

export const generateMetadata = localized(localized(pageTitle('Site Monitor')))

export default async function LivePage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  await enterSite()
  const { unit } = await searchParams
  const keys = await currentKeys()
  return (
    <LiveView
      initialUnit={unit && UNIT_ID.test(unit) ? unit : null}
      canUnits={keys.includes('units')}
      split={(await haulTypes()).length > 0}
      access={{
        dispatch: keys.includes('dispatch'),
        cutover: keys.includes('cutover'),
        maintenance: keys.includes('maintenance'),
      }}
    />
  )
}
