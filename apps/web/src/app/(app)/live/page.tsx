import { LiveView } from '@/components/live/live-view'
import { localized } from '@/lib/i18n'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Peta Live')))

const UNIT_ID = /^[A-Z]{2}-\d{2,3}$/

export default async function LivePage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const { unit } = await searchParams
  const canUnits = (await currentKeys()).includes('units')
  return <LiveView initialUnit={unit && UNIT_ID.test(unit) ? unit : null} canUnits={canUnits} />
}
