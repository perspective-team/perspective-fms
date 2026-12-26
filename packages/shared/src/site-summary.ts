/** Kontrak `GET /api/sites`: satu kartu per site yang boleh dibuka pemanggil. */
import type { KpiShift } from './ui-events'

export type SiteSummary = {
  id: string
  name: string
  /** halaman awal role di site itu; null = role tanpa menu */
  href: string | null
  /** `stale` = telemetri berhenti, `empty` = belum pernah ada data (atau telemetri jalan tapi angka shift belum ditulis, `ageS` terisi), `unavailable` = Redis site tidak menjawab */
  state: 'live' | 'stale' | 'empty' | 'unavailable'
  /** umur data terakhir */
  ageS: number | null
  /** angka shift berjalan, cuma diisi selama `live` */
  units: KpiShift['units'] | null
  production: { label: string; unit: string; actual: number; target: number }[]
  openAlerts: number | null
}

/** Kontrak `GET /<site>/api/site/preview`: peta kecil di kartu site, path SVG siap gambar. */
export type SitePreview = {
  /** null = site belum punya jalan maupun area */
  viewBox: [x: number, y: number, w: number, h: number] | null
  /** letak gambar peta bawaan; null = site memakai peta dasar hasil upload */
  image: [x: number, y: number, w: number, h: number] | null
  roads: string
  areas: { kind: 'loading' | 'dumping' | 'facility'; shape: string; dots: string }[]
}
