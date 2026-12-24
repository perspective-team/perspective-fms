'use client'

import { setSiteTimeZone } from '@fms/domain'

/**
 * Zona waktu site (profil aktif) dari server, dipasang di browser saat render dan dirender paling awal supaya dipakai
 * komponen sesudahnya. Di server tidak dipasang: nilainya satu per proses, jadi jam menunggu `useMounted()`. Semua jam tampil di zona ini, tanpa konversi
 * (meeting 11 Des); ganti profil site memuat ulang halaman.
 */
export function SiteTimeZoneSync({ siteTz }: { siteTz: string }) {
  if (typeof window !== 'undefined') setSiteTimeZone(siteTz)
  return null
}
