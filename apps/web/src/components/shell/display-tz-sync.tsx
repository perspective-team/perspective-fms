'use client'

import { setDisplayTimeZone } from '@fms/domain'

/**
 * Zona waktu tampilan (Pengaturan > Umum) dari server. Dipasang saat render dan dirender paling awal, supaya
 * jam yang diformat komponen sesudahnya sama di SSR dan browser. Ganti zona: `site_changed timezone` memicu
 * `router.refresh()`, prop baru masuk lewat sini.
 */
export function DisplayTimeZoneSync({ tz }: { tz: string }) {
  setDisplayTimeZone(tz)
  return null
}
