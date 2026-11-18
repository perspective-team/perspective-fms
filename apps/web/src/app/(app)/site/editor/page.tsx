import { EditorView } from '@/components/geofences/editor-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Site Editor')))

export default function SiteEditorPage() {
  return <EditorView />
}
