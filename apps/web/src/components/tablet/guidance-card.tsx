'use client'

import { fmtDistance, type ManeuverKind } from '@fms/domain'
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  type LucideIcon,
  TriangleAlert,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { tr } from '@/lib/i18n'
import { useVoiceMuted } from '@/lib/speech'
import { cn } from '@/lib/utils'
import { type Guidance, stepAction } from './guidance'

const ICON: Record<ManeuverKind, LucideIcon> = {
  left: CornerUpLeft,
  right: CornerUpRight,
  straight: ArrowUp,
  uturn: Undo2,
  arrive: Flag,
}

/**
 * Kartu pemandu arah di atas peta tablet (S6): panah + jarak + aksi, atau "Di luar rute". Tombol suara di kanan
 * (bisu disimpan per perangkat). Docs: 06-design-system bagian tablet.
 */
export function GuidanceCard({
  g,
  dest,
  className,
}: {
  g: Guidance
  dest: string | null
  className?: string
}) {
  const [muted, setMuted] = useVoiceMuted()
  const off = g.kind === 'off'
  const Icon = off ? TriangleAlert : ICON[g.step.kind]
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={tr('Arahan')}
      className={cn(
        'flex items-center gap-4 rounded-float border bg-surface-1 p-3 shadow-float',
        off ? 'border-st-delay' : 'border-line',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-14 shrink-0 items-center justify-center rounded-control max-md:size-12',
          off ? 'bg-st-delay text-bg' : 'bg-accent text-accent-ink',
        )}
      >
        <Icon className="size-8 max-md:size-7" strokeWidth={2.5} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        {off ? (
          <>
            <span className="text-title font-semibold text-ink">{tr('Di luar rute')}</span>
            <span className="text-dense text-ink-2">
              {tr('Arahan berhenti sampai unit kembali ke rute.')}
            </span>
          </>
        ) : (
          <>
            <span className="stretch-condensed tabular text-kpi leading-none font-bold text-ink max-md:text-title">
              {fmtDistance(g.distM)}
            </span>
            <span className="truncate text-section font-semibold text-ink">{stepAction(g.step, dest)}</span>
          </>
        )}
      </div>
      <button
        type="button"
        aria-label={tr('Suara arahan')}
        aria-pressed={!muted}
        title={muted ? tr('Suara arahan mati') : tr('Suara arahan aktif')}
        onClick={() => setMuted(!muted)}
        className="flex size-12 shrink-0 items-center justify-center rounded-control border border-line text-ink active:bg-surface-3"
      >
        {muted ? (
          <VolumeX className="size-6 text-ink-3" aria-hidden />
        ) : (
          <Volume2 className="size-6" aria-hidden />
        )}
      </button>
    </section>
  )
}
