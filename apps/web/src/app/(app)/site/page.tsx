import { EditorView } from '@/components/geofences/editor-view'
import { localized } from '@/lib/i18n'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = localized(localized(pageTitle('Site Monitoring')))

export default async function SitePage() {
  await applyRequestSite()
  const keys = await currentKeys()
  return <EditorView readOnly canEdit={keys.includes('site_editor')} />
}
