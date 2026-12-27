'use client'

import type { UnitStatus } from '@fms/shared'
import { Hourglass, Layers, ListTree, type LucideIcon, Maximize, Pause, Wrench } from 'lucide-react'
import type { LayerGroup } from '@/components/map/style'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { localized, tr } from '@/lib/i18n'
import { STATUS_DOT, STATUS_LABEL, STATUS_ORDER } from '@/lib/status'
import { cn } from '@/lib/utils'

const LAYER_LABEL: Record<LayerGroup, string> = localized(
  localized(
    localized({
      geofences: 'Geofence (muat, buang, zona)',
      areaLabels: 'Nama area',
      roads: 'Jalan & batas kecepatan',
      km: 'Patok KM',
      contours: 'Kontur',
      benches: 'Jenjang pit & disposal',
      cameras: 'Kamera',
      trail: 'Jejak 10 menit unit terpilih',
      sta: 'STA jalan (zoom dekat)',
      signs: 'Rambu jalan (zoom dekat)',
      design: 'Desain pit',
    }),
  ),
)

/** Simbol lencana status di peta (digambar di `map/icons.ts` makeBadge); operasi & offline tanpa lencana. */
const STATUS_GLYPH: Partial<Record<UnitStatus, LucideIcon>> = {
  delay: Hourglass,
  standby: Pause,
  breakdown: Wrench,
  maintenance: Wrench,
}

const btn =
  'flex h-9 items-center gap-2 rounded-control border border-line bg-surface-1/95 px-3 text-dense text-ink shadow-float hover:bg-surface-2'

export function MapControls({
  layers,
  onToggle,
  onFit,
}: {
  layers: Record<LayerGroup, boolean>
  onToggle: (g: LayerGroup, v: boolean) => void
  onFit: () => void
}) {
  return (
    <div className="flex gap-2">
      <Popover>
        <PopoverTrigger className={btn}>
          <Layers className="size-4" aria-hidden /> Layer
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-72 border-line bg-surface-2 p-3">
          <p className="mb-2 text-ui font-semibold text-ink">{tr('Layer peta')}</p>
          <div className="flex flex-col gap-2">
            {(Object.keys(LAYER_LABEL) as LayerGroup[]).map((g) => (
              <div key={g} className="flex items-center gap-2.5">
                <Checkbox
                  id={`layer-${g}`}
                  checked={layers[g]}
                  onCheckedChange={(v) => onToggle(g, v === true)}
                />
                <label htmlFor={`layer-${g}`} className="cursor-pointer text-dense text-ink">
                  {LAYER_LABEL[g]}
                </label>
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <Popover>
        <PopoverTrigger className={btn}>
          <ListTree className="size-4" aria-hidden /> {tr('Legenda')}
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-72 border-line bg-surface-2 p-3">
          <p className="mb-2 text-ui font-semibold text-ink">{tr('Status unit')}</p>
          <ul className="mb-3 grid grid-cols-2 gap-1.5">
            {STATUS_ORDER.filter((s) => s !== 'maintenance').map((s) => {
              const Glyph = STATUS_GLYPH[s]
              return (
                <li key={s} className="flex items-center gap-2 text-dense text-ink">
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-4 items-center justify-center rounded-full text-accent-ink',
                      s === 'offline' ? 'border border-dashed border-ink-2 bg-st-offline/50' : STATUS_DOT[s],
                    )}
                  >
                    {Glyph ? <Glyph className="size-2.5" strokeWidth={3} /> : null}
                  </span>
                  {STATUS_LABEL[s]}
                </li>
              )
            })}
          </ul>
          <p className="mb-1 text-ui font-semibold text-ink">{tr('Cara baca unit')}</p>
          <ul className="mb-3 flex flex-col gap-1 text-dense text-ink-2">
            <li>{tr('Lingkaran di bawah unit: warna status.')}</li>
            <li>{tr('Ikon kecil di pojok unit: jam pasir delay, jeda standby, kunci breakdown.')}</li>
            <li>{tr('Unit pudar dengan lingkaran putus-putus: offline, tidak kirim data.')}</li>
            <li>{tr('Ada muatan di bak: truk sedang bawa material.')}</li>
            <li>{tr('Lingkaran tebal bercahaya: unit yang sedang dipilih.')}</li>
            <li>{tr('Lingkaran merah berkedip: breakdown. Lingkaran oranye: overspeed.')}</li>
          </ul>
          <p className="mb-1 text-ui font-semibold text-ink">{tr('Area di peta')}</p>
          <ul className="flex flex-col gap-1 text-dense text-ink-2">
            <li>{tr('Biru: front loading. Ungu: dumping point.')}</li>
            <li>{tr('Garis kuning putus-putus: zona batas kecepatan.')}</li>
            <li>{tr('Garis miring merah: area terlarang.')}</li>
          </ul>
        </PopoverContent>
      </Popover>
      <button type="button" className={btn} onClick={onFit} aria-label={tr('Tampilkan seluruh site')}>
        <Maximize className="size-4" aria-hidden />
      </button>
    </div>
  )
}
