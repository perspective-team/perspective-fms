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
 * Blok pemandu arah di atas panel kanan tablet (HP: baris pertama di bawah peta), jadi peta tidak tertutup sama
 * sekali: panah + jarak + aksi, baris langkah berikutnya, atau "Di luar rute". Tombol suara di kanan (bisu disimpan
 * per perangkat). Docs: 06-design-system bagian tablet.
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
        // rapat: panel kanan 1280x800 harus muat tanpa gulir (e2e tablet-guidance)
        // latar + garis kiri sendiri supaya blok Arahan tidak menyatu dengan blok rambu + speed di bawahnya
        'flex items-center gap-3 border-l-4 py-1.5 pr-5 pl-4 max-md:py-2 max-md:pr-4 max-md:pl-3',
        off ? 'border-st-delay bg-st-delay/10' : 'border-accent bg-accent/10',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-11 shrink-0 items-center justify-center rounded-control max-md:size-10',
          off ? 'bg-st-delay text-bg' : 'bg-accent text-accent-ink',
        )}
      >
        <Icon className="size-7 max-md:size-6" strokeWidth={2.5} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        {off ? (
          <>
            <span className="text-section font-semibold text-ink">{tr('Di luar rute')}</span>
            <span className="text-dense text-ink-2">
              {tr('Arahan berhenti sampai unit kembali ke rute.')}
            </span>
          </>
        ) : (
          <>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="stretch-condensed tabular shrink-0 text-kpi leading-none font-bold text-ink">
                {fmtDistance(g.distM)}
              </span>
              <span className="truncate text-section font-semibold text-ink">{stepAction(g.step, dest)}</span>
            </span>
            {g.nextLine ? <span className="truncate text-dense text-ink-2">{g.nextLine}</span> : null}
          </>
        )}
      </div>
      <button
        type="button"
        aria-label={tr('Suara arahan')}
        aria-pressed={!muted}
        title={muted ? tr('Suara arahan mati') : tr('Suara arahan aktif')}
        onClick={() => setMuted(!muted)}
        className="flex size-11 shrink-0 items-center justify-center rounded-control border border-line text-ink active:bg-surface-3"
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
