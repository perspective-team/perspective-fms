'use client'

import { fmtDateTimeSec, fmtTimeSec, tzLabel } from '@fms/domain'
import { Cctv, VideoOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { useMounted } from '@/lib/use-mounted'
import { cn } from '@/lib/utils'

export type CameraTile = {
  id: string
  name: string
  kind: string
  video: string | null
  /** posisi CCTV tetap; dashcam ikut posisi live unitnya (id = id unit) */
  pos?: { lon: number; lat: number }
}

function useSecondTick() {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
}

function Clock() {
  useSecondTick()
  if (!useMounted()) return <span className="inline-block w-24">&nbsp;</span>
  return (
    <span className="tabular">
      {fmtTimeSec(siteNow())} {tzLabel()}
    </span>
  )
}

/** Jam live gaya CCTV, ukuran ikut lebar layar kamera (cqw) supaya sebanding dengan nama yang tertempel di video. */
function CctvClock() {
  useSecondTick()
  if (!useMounted()) return null
  return (
    <span className="absolute top-[2cqw] left-[2cqw] font-mono text-[3.3cqw] leading-none text-video-ink tabular [paint-order:stroke_fill] [-webkit-text-stroke:0.3cqw_var(--video-casing)]">
      {fmtDateTimeSec(siteNow())} {tzLabel()}
    </span>
  )
}

/** Putar mp4 langsung, atau HLS (.m3u8): native di Safari, hls.js (dimuat belakangan) di browser lain. */
function CameraVideo({ src, label, onError }: { src: string; label: string; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    if (!src.endsWith('.m3u8') || video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src
      return
    }
    let hls: import('hls.js').default | null = null
    let cancelled = false
    import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return
      if (!Hls.isSupported()) return onError()
      hls = new Hls({ lowLatencyMode: true })
      hls.on(Hls.Events.ERROR, (_e, data) => data.fatal && onError())
      hls.loadSource(src)
      hls.attachMedia(video)
    }, onError)
    return () => {
      cancelled = true
      hls?.destroy()
    }
  }, [src, onError])
  return (
    <video
      ref={ref}
      autoPlay
      muted
      loop
      playsInline
      onError={onError}
      className="size-full object-cover"
      aria-label={tr('Rekaman {0}', label)}
    />
  )
}

/**
 * Layar satu kamera (video + overlay status), dipakai di grid dan di modal.
 * mp4 lokal dibuat lewat scripts/cctv.sh yang menempel nama kamera di gambar, jadi label nama app disembunyikan
 * dan jam tampil gaya CCTV di pojok kiri atas (jam live, bukan jam tertempel yang mulai ulang tiap loop).
 */
export function CameraScreen({ c, className }: { c: CameraTile; className?: string }) {
  const [failed, setFailed] = useState(false)
  const onError = useCallback(() => setFailed(true), [])
  const live = c.video !== null && !failed
  const burned = live && c.video?.startsWith('/media/')
  return (
    <div className={cn('@container relative aspect-video overflow-hidden bg-surface-2', className)}>
      {live && c.video ? (
        <CameraVideo src={c.video} label={c.name} onError={onError} />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-2 text-ink-3">
          <VideoOff className="size-8" aria-hidden />
          <p className="text-dense">{failed ? tr('Stream terputus') : tr('Belum tersambung')}</p>
          <p className="max-w-[80%] text-center text-label">
            {failed
              ? tr('Kamera tidak mengirim gambar. Muat ulang halaman atau cek koneksi kamera.')
              : tr('Stream RTSP/ONVIF masuk lewat media gateway saat kamera site terhubung.')}
          </p>
        </div>
      )}
      {burned && <CctvClock />}
      <div
        className={cn(
          'absolute inset-x-0 top-0 flex items-center justify-between px-3 py-2 text-label text-ink',
          !burned && 'bg-gradient-to-b from-bg/85 to-transparent',
        )}
      >
        <span className={cn('flex items-center gap-1.5 font-medium', burned && 'sr-only')}>
          <Cctv className="size-3.5" aria-hidden /> {c.id} {c.name}
        </span>
        <span className={cn('flex items-center gap-1.5', burned && 'ml-auto rounded-sign bg-bg/70 px-1.5')}>
          <span
            aria-hidden
            className={cn('size-2 rounded-full', live ? 'bg-st-breakdown' : 'bg-st-offline')}
          />
          {live ? 'Live' : 'Offline'}
        </span>
      </div>
      {!burned && (
        <div className="absolute right-3 bottom-2 rounded-sign bg-bg/70 px-1.5 text-label text-ink">
          <Clock />
        </div>
      )}
    </div>
  )
}
