import { siteFiles } from '@fms/shared/master'
import { z } from 'zod'

/** Kelonggaran di luar batas peta site (derajat, sekitar 1 km), sama dengan batas tetap bka sebelumnya. */
const MARGIN_DEG = 0.01

/**
 * Batas koordinat yang boleh disimpan (geofence, jalan, rambu, STA, titik perintah): `bounds` site-meta.json profil
 * aktif + kelonggaran. Dulu angka bka ditulis tetap di tiap skema; sejak profil MBMA (Morowali, 21 Des) ikut profil.
 */
export function siteBounds(): [number, number, number, number] {
  const [w, s, e, n] = siteFiles.meta().bounds
  return [w - MARGIN_DEG, s - MARGIN_DEG, e + MARGIN_DEG, n + MARGIN_DEG]
}

const OUTSIDE = 'Titik di luar area site'

export const siteLon = z.number().refine((v) => {
  const [w, , e] = siteBounds()
  return v >= w && v <= e
}, OUTSIDE)

export const siteLat = z.number().refine((v) => {
  const [, s, , n] = siteBounds()
  return v >= s && v <= n
}, OUTSIDE)
