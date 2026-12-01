'use client'

import { setDisplayTimeZone, setSiteTimeZone } from '@fms/domain'

/**
 * Zona waktu site (profil aktif, untuk jam shift) dan zona tampilan (Pengaturan > Umum) dari server. Dipasang
 * saat render dan dirender paling awal, supaya jam yang diformat komponen sesudahnya sama di SSR dan browser.
 * Ganti zona: `site_changed timezone` memicu `router.refresh()`, prop baru masuk lewat sini.
 */
export function DisplayTimeZoneSync({ tz, siteTz }: { tz: string; siteTz: string }) {
  setSiteTimeZone(siteTz)
  setDisplayTimeZone(tz)
  return null
}
