import { Ban, Flag, Gauge, Pickaxe, SquareDashed, Truck, Warehouse } from 'lucide-react'
import { localized } from '@/lib/i18n'

export const GF_TYPES = [
  'loading',
  'dumping',
  'destination',
  'speed_zone',
  'restricted',
  'checkpoint',
  'facility',
] as const
export type GfType = (typeof GF_TYPES)[number]

export const GF_TYPE_LABEL: Record<GfType, string> = localized(
  localized(
    localized({
      loading: 'Area front',
      dumping: 'Processor',
      destination: 'Destination',
      speed_zone: 'Zona speed',
      restricted: 'Area terlarang',
      checkpoint: 'Checkpoint',
      facility: 'Fasilitas',
    }),
  ),
)

export const GF_TYPE_ICON = {
  loading: Pickaxe,
  dumping: Truck,
  destination: SquareDashed,
  speed_zone: Gauge,
  restricted: Ban,
  checkpoint: Flag,
  facility: Warehouse,
} as const

/** Kelas warna titik penanda per tipe (token, sama dengan warna di peta). */
export const GF_TYPE_DOT: Record<GfType, string> = {
  loading: 'bg-gf-loading',
  dumping: 'bg-gf-dumping',
  destination: 'bg-gf-destination',
  speed_zone: 'bg-accent',
  restricted: 'bg-st-breakdown',
  checkpoint: 'bg-ink-2',
  facility: 'bg-ink-3',
}

export type GfProps = {
  id: string
  name: string
  type: GfType
  /** area kerja pemilik kotak destination (null untuk tipe lain) */
  parentId: string | null
  speedLimitKmh: number | null
  materialCode: string | null
  loaderUnitId: string | null
  /** simpul jalan tempat truk berhenti (area muat/buang), diisi server */
  nodeId: string | null
  isActive: boolean
  source: 'editor' | 'site'
  shape: { kind: 'polygon' } | { kind: 'circle'; center: [number, number]; radiusM: number }
}
