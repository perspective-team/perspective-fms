import { EditorView } from '@/components/geofences/editor-view'
import { currentKeys } from '@/server/auth/access'
import { enterSite } from '@/server/auth/session'

/** View dan Editor view satu komponen: tidak dipasang ulang saat pindah tampilan. */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  await enterSite()
  const keys = await currentKeys()
  return (
    <>
      <EditorView canSwitch={keys.includes('geofences') && keys.includes('site_editor')} />
      {children}
    </>
  )
}
