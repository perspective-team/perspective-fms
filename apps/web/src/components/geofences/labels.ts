import type { SignType } from '@fms/shared'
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
      // istilah Site Editor (spek 8 Des): area kerja + kotak antrian satu grup
      loading: 'Front loading',
      dumping: 'Dumping point',
      destination: 'Kotak antrean',
      speed_zone: 'Zona batas kecepatan',
      restricted: 'Area terlarang',
      checkpoint: 'Checkpoint',
      facility: 'Fasilitas',
    }),
  ),
)

const URGENT_LABEL = localized({ v: 'Request material' })

/** Label tipe satu geofence: processor yang dijadikan request material tampil sebagai Request material. */
export function gfTypeLabel(p: { type: GfType; urgent?: boolean }): string {
  return p.type === 'dumping' && p.urgent ? URGENT_LABEL.v : GF_TYPE_LABEL[p.type]
}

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
  facility: 'bg-gf-infra',
}

export type RoadKind = 'haul' | 'rim' | 'ramp' | 'dump_ramp' | 'access'
export const ROAD_KIND_LABEL: Record<RoadKind, string> = localized({
  haul: 'Haul',
  rim: 'Rim',
  ramp: 'Ramp',
  dump_ramp: 'Ramp disposal',
  access: 'Akses',
})

/** Nama jenis rambu (urutan = `SIGN_TYPES`). */
export const SIGN_LABEL: Record<SignType, string> = localized({
  speed_limit: 'Batas kecepatan',
  uphill: 'Tanjakan',
  downhill: 'Turunan',
  sharp_curve: 'Tikungan tajam',
  intersection: 'Simpang',
  stop: 'Stop',
  equipment_area: 'Area kerja alat',
  dust: 'Debu / jarak pandang',
  no_overtaking: 'Larangan menyalip',
  text: 'Teks bebas',
})

export type GfProps = {
  id: string
  name: string
  type: GfType
  /** area kerja pemilik kotak antrian (null untuk tipe lain) */
  parentId: string | null
  speedLimitKmh: number | null
  materialCode: string | null
  loaderUnitId: string | null
  /** front loading: waktu muat per truk (menit), null = bawaan */
  loadMin?: number | null
  /** simpul jalan tempat truk berhenti (area muat/buang), diisi server */
  nodeId: string | null
  /** true = titik henti dipilih admin di Site Editor, false = dipilih otomatis (simpul terdekat) */
  nodeManual?: boolean
  isActive: boolean
  /** request material: processor darurat di tempat, tanpa kotak antrian */
  urgent?: boolean
  /** request material: target (null = tanpa target), capaian sejak dinyalakan, dan tanda ditutup worker */
  urgentTarget?: { unit: 'rit' | 'volume'; value: number } | null
  urgentProgress?: { rit: number; volume: number }
  urgentClosedByTarget?: boolean
  source: 'editor' | 'site'
  shape: { kind: 'polygon' } | { kind: 'circle'; center: [number, number]; radiusM: number }
  /** versi baris (ISO) dari /api/site/geofences, dikirim balik saat simpan sebagai `expectUpdatedAt` */
  updatedAt?: string
}
