'use client'

import { shiftAt } from '@fms/domain'
import type { FeatureCollection } from 'geojson'
import { ChevronLeft, ChevronRight, Maximize } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { StatusBadge } from '@/components/live/status-badge'
import { PointsMap } from '@/components/map/points-map'
import { SiteLink as Link } from '@/components/site-link'
import { Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { UnitMiniMap } from '@/components/units/unit-mini-map'
import { localized, tr } from '@/lib/i18n'
import { liveOperator } from '@/lib/live/operator'
import { siteNow, useUnits } from '@/lib/live/store'
import { reasonText, useOperators, useReasonName, useSiteMeta, useUnitsMaster } from '@/lib/queries'
import { ACTIVITY_LABEL } from '@/lib/status'
import { CameraScreen, type CameraTile } from './camera-screen'

const KIND_LABEL: Record<string, string> = localized({
  ptz: 'Kamera PTZ',
  fixed: 'Kamera tetap',
  dashcam: 'Dashcam unit',
})

/** Lokasi CCTV di peta kecil (ikon kamera sama seperti Site Monitor). */
function CameraMiniMap({ pos }: { pos: { lon: number; lat: number } }) {
  const meta = useSiteMeta()
  const points = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] },
          properties: { icon: 'camera' },
        },
      ],
    }),
    [pos.lon, pos.lat],
  )
  return (
    <div className="relative aspect-video overflow-hidden rounded-control border border-line bg-surface-2">
      {meta.data ? (
        <PointsMap meta={meta.data} points={points} focus={pos} interactive={false} className="size-full" />
      ) : (
        <Skeleton className="absolute inset-0 rounded-none" />
      )}
    </div>
  )
}

/** Info live unit pemilik dashcam: status, operator, aktivitas, speed, lokasi. */
function DashcamUnitInfo({ unitId }: { unitId: string }) {
  const u = useUnits((s) => s.units[unitId])
  const reasonName = useReasonName(u?.rs)
  const masters = useUnitsMaster()
  const operators = useOperators()
  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  if (!u) return <p className="text-dense text-ink-2">{tr('Data live unit belum ada')}</p>
  const master = masters.data?.find((m) => m.id === u.id)
  const operator = liveOperator({
    loggedIn: u.loggedIn,
    operatorId: u.operatorId,
    names,
    rosterName: shiftAt(siteNow()).code === 'DS' ? master?.crewAName : master?.crewBName,
  })
  const act = u.st === 'operating' || u.st === 'delay' ? u.act : null
  return (
    <div className="flex flex-col gap-2">
      <StatusBadge status={u.st} reason={reasonText(u.rs, reasonName)} className="self-start" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense">
        <dt className="text-ink-2">Operator</dt>
        <dd className="text-right text-ink">
          {operator.name ?? '-'}
          {operator.scheduled && operator.name ? (
            <span className="text-label text-ink-3"> {tr('terjadwal')}</span>
          ) : null}
        </dd>
        {u.fl && (
          <>
            <dt className="text-ink-2">Fleet</dt>
            <dd className="text-right text-ink">{u.fl}</dd>
          </>
        )}
        {act && (
          <>
            <dt className="text-ink-2">{tr('Aktivitas')}</dt>
            <dd className="text-right text-ink">{ACTIVITY_LABEL[act]}</dd>
          </>
        )}
        <dt className="text-ink-2">{tr('Kecepatan')}</dt>
        <dd className={`tabular text-right ${u.ovs ? 'text-sev-serious' : 'text-ink'}`}>
          {u.limit != null ? tr('{0} / {1} km/jam', u.spd, u.limit) : tr('{0} km/jam', u.spd)}
        </dd>
        <dt className="text-ink-2">{tr('Lokasi')}</dt>
        <dd className="text-right text-ink">{u.loc ?? '-'}</dd>
      </dl>
    </div>
  )
}

/** Tampilan besar satu kamera. `index` null = tertutup; panah kiri/kanan (tombol atau keyboard) pindah kamera. */
export function CameraDialog({
  cameras,
  index,
  onIndex,
}: {
  cameras: CameraTile[]
  index: number | null
  onIndex: (i: number | null) => void
}) {
  const screen = useRef<HTMLDivElement>(null)
  const c = index === null ? null : cameras[index]
  const go = (step: number) => index !== null && onIndex((index + step + cameras.length) % cameras.length)
  const dashcam = c?.kind === 'dashcam'
  return (
    <Dialog open={c != null} onOpenChange={(o) => !o && onIndex(null)}>
      {c && (
        <DialogContent
          className="gap-0 overflow-hidden p-0 sm:max-w-6xl lg:grid-cols-[1fr_20rem]"
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') go(-1)
            if (e.key === 'ArrowRight') go(1)
          }}
        >
          <div className="flex items-center bg-bg">
            <div ref={screen} className="relative flex w-full items-center bg-bg">
              {/* key: ganti kamera = video & status error baru */}
              <CameraScreen key={c.id} c={c} className="w-full" />
              <Button
                size="icon-sm"
                variant="secondary"
                className="absolute right-3 bottom-3"
                aria-label={tr('Layar penuh')}
                title={tr('Layar penuh')}
                onClick={() => void screen.current?.requestFullscreen?.()}
              >
                <Maximize />
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-4 p-4">
            <div className="pr-8">
              <DialogTitle className="text-section">
                {c.id} {c.name}
              </DialogTitle>
              <DialogDescription className="mt-1 text-dense">
                {KIND_LABEL[c.kind] ?? tr('Kamera')}
              </DialogDescription>
            </div>
            {dashcam ? (
              <>
                <DashcamUnitInfo unitId={c.id} />
                <UnitMiniMap unitId={c.id} />
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`/live?unit=${c.id}`}>{tr('Lihat di Site Monitor')}</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/units/${c.id}`}>{tr('Detail unit')}</Link>
                  </Button>
                </div>
              </>
            ) : c.pos ? (
              <div className="flex flex-col gap-2">
                <p className="text-dense text-ink-2">{tr('Lokasi kamera')}</p>
                <CameraMiniMap pos={c.pos} />
              </div>
            ) : null}
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
              <Button size="sm" variant="ghost" onClick={() => go(-1)}>
                <ChevronLeft aria-hidden /> {tr('Sebelumnya')}
              </Button>
              <span className="tabular text-label text-ink-2">
                {(index ?? 0) + 1} / {cameras.length}
              </span>
              <Button size="sm" variant="ghost" onClick={() => go(1)}>
                {tr('Berikutnya')} <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
