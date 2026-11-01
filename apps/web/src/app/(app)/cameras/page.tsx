import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { siteFiles } from '@fms/shared/master'
import { CameraGrid, type CameraTile } from '@/components/cameras/camera-grid'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { localized, tr } from '@/lib/i18n'
import { applyRequestLocale, pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Kamera')))
export const dynamic = 'force-dynamic'

/** Video lokal opsional di public/media/cameras/<ID>.mp4. */
function videoFor(id: string): string | null {
  const file = join(process.cwd(), 'public', 'media', 'cameras', `${id}.mp4`)
  return existsSync(file) ? `/media/cameras/${id}.mp4` : null
}

export default async function CamerasPage() {
  await applyRequestLocale()
  type F = { properties: { id: string; name: string; kind: string } }
  const cameras: CameraTile[] = (siteFiles.cameras().features as F[]).map((f) => ({
    id: f.properties.id,
    name: f.properties.name,
    kind: f.properties.kind,
    video: videoFor(f.properties.id),
  }))
  const dashcams: CameraTile[] = ['DT-204', 'DT-103'].map((u) => ({
    id: u,
    name: 'Dashcam',
    kind: 'dashcam',
    video: videoFor(`dashcam-${u}`),
  }))
  return (
    <PageBody>
      <PageHeader
        title={tr('Kamera')}
        description={tr(
          'CCTV tambang dan dashcam unit. Siap disambung ke kamera & GPS yang sudah terpasang di site.',
        )}
      />
      <CameraGrid cameras={cameras} />
      <h2 className="text-section font-semibold text-ink">{tr('Dashcam unit')}</h2>
      <CameraGrid cameras={dashcams} />
    </PageBody>
  )
}
