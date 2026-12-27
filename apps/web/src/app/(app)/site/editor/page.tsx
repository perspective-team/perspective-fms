import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Site Editor (Editor view)')))

/** Editor view. Isinya di ../layout.tsx, aksesnya dicek proxy.ts (kunci site_editor). */
export default function SiteEditorPage() {
  return null
}
