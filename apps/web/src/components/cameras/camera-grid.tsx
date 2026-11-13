'use client'

import { fmtTimeSec, tzLabel } from '@fms/domain'
import { Cctv, VideoOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { cn } from '@/lib/utils'

export type CameraTile = { id: string; name: string; kind: string; video: string | null }

function Clock() {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <span className="tabular">
      {fmtTimeSec(siteNow())} {tzLabel()}
    </span>
  )
}

/** Grid kamera. Video lokal diputar berulang tanpa suara; tanpa video tampil placeholder yang jelas. */
export function CameraGrid({ cameras }: { cameras: CameraTile[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {cameras.map((c) => (
        <li
          key={c.id}
          className="relative aspect-video overflow-hidden rounded-control border border-line bg-surface-2"
        >
          {c.video ? (
            <video
              src={c.video}
              autoPlay
              muted
              loop
              playsInline
              className="size-full object-cover"
              aria-label={tr('Rekaman {0}', c.name)}
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-2 text-ink-3">
              <VideoOff className="size-8" aria-hidden />
              <p className="text-dense">{tr('Belum tersambung')}</p>
              <p className="max-w-[80%] text-center text-label">
                {tr('Stream RTSP/ONVIF masuk lewat media gateway saat kamera site terhubung.')}
              </p>
            </div>
          )}
          <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-bg/85 to-transparent px-3 py-2 text-label text-ink">
            <span className="flex items-center gap-1.5 font-medium">
              <Cctv className="size-3.5" aria-hidden /> {c.id} {c.name}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={cn('size-2 rounded-full', c.video ? 'bg-st-breakdown' : 'bg-st-offline')}
              />
              {c.video ? 'Live' : 'Offline'}
            </span>
          </div>
          <div className="absolute right-3 bottom-2 rounded-sign bg-bg/70 px-1.5 text-label text-ink">
            <Clock />
          </div>
        </li>
      ))}
    </ul>
  )
}
