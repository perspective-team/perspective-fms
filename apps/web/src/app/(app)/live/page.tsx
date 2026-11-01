import { LiveView } from '@/components/live/live-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Peta Live')))

export default function LivePage() {
  return <LiveView />
}
