'use client'

import { setSiteTimeZone } from '@fms/domain'

/**
 * Zona waktu site (profil aktif) dari server, dipasang saat render dan dirender paling awal supaya jam yang
 * diformat komponen sesudahnya sama di SSR dan browser. Semua jam tampil di zona ini, tanpa konversi
 * (meeting 11 Des); ganti profil site memuat ulang halaman.
 */
// shortcut: zona waktu SSR satu per proses, HTML pertama bisa salah zona kalau dua site dirender bersamaan; bereskan di tahap 3 sebelum web melayani dua site
export function SiteTimeZoneSync({ siteTz }: { siteTz: string }) {
  setSiteTimeZone(siteTz)
  return null
}
