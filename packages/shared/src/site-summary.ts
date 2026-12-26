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
