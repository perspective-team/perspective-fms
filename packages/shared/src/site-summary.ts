/** Kontrak `GET /api/sites`: satu kartu per site yang boleh dibuka pemanggil. */
import type { UnitStatus } from './domain-enums'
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
  areas: { kind: 'loading' | 'dumping'; shape: string; dots: string }[]
  /** titik (lon, lat) di peta ini: x = (lon - west) * kx, y = (north - lat) * ky */
  project: [west: number, north: number, kx: number, ky: number]
}

/** Alert semuda ini naik ke baris pertama dan disorot di Sites overview. */
export const TV_FRESH_S = 20

export type TvAlert = {
  id: number
  severity: 'critical' | 'warning'
  title: string
  location: string | null
  /** umur menurut jam site */
  ageS: number
}

/** Kontrak `GET /api/sites/tv`: ringkasan site ditambah isi kartu Sites overview. */
export type TvSite = SiteSummary & {
  /** cuma diisi selama `state` = `live` */
  live: {
    /** jam site (ISO), dan tulisan jamnya di zona waktu site */
    now: string
    clock: string
    tz: string
    shiftName: string
    /** bagian shift yang sudah lewat, 0 sampai 1 */
    progress: number
    units: [id: string, lon: number, lat: number, status: UnitStatus][]
    /** material pertama per jam shift; `volume` null = jamnya belum selesai */
    hourly: {
      label: string
      unit: string
      plan: number
      hours: { hour: string; volume: number | null }[]
    } | null
  } | null
  /** alert terbuka terpenting; null = tidak bisa dibaca */
  alerts: TvAlert[] | null
}
