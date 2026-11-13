'use client'

import { fmtDistance, type ManeuverKind } from '@fms/domain'
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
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
  keep_left: ArrowUpLeft,
  keep_right: ArrowUpRight,
  uturn: Undo2,
  arrive: Flag,
}

/**
 * Blok pemandu arah di atas panel kanan tablet (HP: baris pertama di bawah peta), jadi peta tidak tertutup sama
 * sekali: panah besar + jarak + aksi, baris langkah berikutnya dengan panahnya, atau "Keluar dari rute" + jarak ke
 * rute. Tombol suara di baris bawah (bisu disimpan per perangkat). Docs: 06-design-system bagian tablet.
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
  const NextIcon = !off && g.next ? ICON[g.next.kind] : null
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={tr('Arahan')}
      className={cn(
        // tinggi blok arahan + kolom speed di sebelahnya = tinggi dua blok lama: panel kanan 1280x800 tetap muat
        // tanpa gulir (e2e tablet-guidance)
        'flex min-w-0 flex-col gap-1 border-l-[6px] py-1.5 pr-3 pl-4 max-md:pl-3',
        off ? 'border-st-delay bg-st-delay/15' : 'border-accent-line bg-accent/15',
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            'flex size-16 shrink-0 items-center justify-center rounded-control max-md:size-14',
            off ? 'bg-st-delay text-bg' : 'bg-accent text-accent-ink',
          )}
        >
          <Icon className="size-11 max-md:size-10" strokeWidth={2.75} />
        </span>
        {/* keluar rute: jarak ke garis rute + jalan rute terdekat, bentuknya sama dengan langkah biasa */}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="stretch-condensed tabular text-hero leading-none font-bold text-ink">
            {fmtDistance(off ? g.offM : g.distM)}
          </span>
          <span className="truncate text-title font-semibold text-ink">
            {off ? (g.road ? tr('Kembali ke {0}', g.road) : tr('Kembali ke rute')) : stepAction(g.step, dest)}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-section font-medium text-ink-2">
          {off ? (
            <span className="flex min-w-0 items-center gap-2 font-bold tracking-wide text-ink uppercase">
              <TriangleAlert className="size-5 shrink-0" strokeWidth={2.5} aria-hidden />
              <span className="truncate">{tr('Keluar dari rute')}</span>
            </span>
          ) : g.next && NextIcon ? (
            <>
              <NextIcon className="size-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden />
              <span className="truncate">{g.next.line}</span>
            </>
          ) : null}
        </span>
        <button
          type="button"
          aria-label={tr('Suara arahan')}
          aria-pressed={!muted}
          title={muted ? tr('Suara arahan mati') : tr('Suara arahan aktif')}
          onClick={() => setMuted(!muted)}
          className="flex size-10 shrink-0 items-center justify-center rounded-control border border-line bg-surface-1 text-ink active:bg-surface-3"
        >
          {muted ? (
            <VolumeX className="size-6 text-ink-3" aria-hidden />
          ) : (
            <Volume2 className="size-6" aria-hidden />
          )}
        </button>
      </div>
    </section>
  )
}
