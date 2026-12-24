import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { siteFiles } from '@fms/shared/master'
import { CameraGrid, type CameraTile } from '@/components/cameras/camera-grid'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { localized, tr } from '@/lib/i18n'
import { applyRequestLocale, pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = localized(localized(pageTitle('Kamera')))
export const dynamic = 'force-dynamic'

/**
 * shortcut: stream dummy = CCTV tol publik Jabodetabek (daftar dari github.com/SkyUnik/CCTV-Jakarta),
 * bukan kamera tambang. URL bisa mati kapan saja; ganti ke media gateway site saat kamera asli tersambung.
 */
const DEMO_STREAMS: Record<string, string> = {
  'CAM-01': 'https://pub2.hk-opt.com/LiveApp/streams/501026346597024351642009.m3u8',
  'CAM-02': 'https://cctvjorrw1.com/KM/7+950B.m3u8',
  'CAM-03': 'https://cctv.kkdm.co.id/api/cctv/1/4/index.m3u8',
  'CAM-04': 'https://camera.jtd.co.id/camera/share/tios/2/25/index.m3u8',
  'CAM-05': 'https://pub2.hk-opt.com/LiveApp/streams/420058855294412322884038.m3u8',
  'CAM-06': 'https://cctvjorrw1.com/JLB/KM3+415A.m3u8',
  'dashcam-DT-204': 'https://cctv.kkdm.co.id/api/cctv/1/1/index.m3u8',
  'dashcam-DT-103': 'https://pub2.hk-opt.com/LiveApp/streams/179954112963766001683574.m3u8',
}

/** Video lokal public/media/cameras/<ID>.mp4 menang; kalau tidak ada pakai stream dummy. */
function videoFor(id: string): string | null {
  const file = join(process.cwd(), 'public', 'media', 'cameras', `${id}.mp4`)
  return existsSync(file) ? `/media/cameras/${id}.mp4` : (DEMO_STREAMS[id] ?? null)
}

export default async function CamerasPage() {
  await applyRequestSite()
  await applyRequestLocale()
  type F = {
    properties: { id: string; name: string; kind: string }
    geometry: { coordinates: [number, number] }
  }
  const cameras: CameraTile[] = (siteFiles.cameras().features as F[]).map((f) => ({
    id: f.properties.id,
    name: f.properties.name,
    kind: f.properties.kind,
    video: videoFor(f.properties.id),
    pos: { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] },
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
