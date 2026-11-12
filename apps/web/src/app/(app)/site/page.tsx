import { EditorView } from '@/components/geofences/editor-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Site Monitoring')))

export default function SitePage() {
  return <EditorView />
}
