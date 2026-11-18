import { PHOTO_SIZE_PX } from './master-records'

/** Inisial untuk avatar tanpa foto: huruf pertama dua kata pertama ("Agus Setiawan" jadi "AS"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return (
    words
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?'
  )
}

/** URL foto dengan versi, jadi cache browser otomatis ganti saat foto diubah. null = belum ada foto. */
export function photoUrl(id: string, photoUpdatedAt: string | null): string | null {
  return photoUpdatedAt
    ? `/api/operators/${encodeURIComponent(id)}/photo?v=${encodeURIComponent(photoUpdatedAt)}`
    : null
}

/** URL foto operator sesi tablet ini (sesi tablet, bukan login control room). null = belum ada foto. */
export function tabletPhotoUrl(photoUpdatedAt: string | null): string | null {
  return photoUpdatedAt ? `/api/tablet/photo?v=${encodeURIComponent(photoUpdatedAt)}` : null
}

/** URL foto di daftar nama layar login tablet (belum ada sesi), dibatasi ke daftar unit itu. */
export function rosterPhotoUrl(unitId: string, id: string, photoUpdatedAt: string | null): string | null {
  return photoUpdatedAt
    ? `/api/tablet/operators/${encodeURIComponent(id)}/photo?unit=${encodeURIComponent(unitId)}&v=${encodeURIComponent(photoUpdatedAt)}`
    : null
}

/**
 * Kecilkan foto di browser: potong tengah jadi persegi, 256 px, JPEG. Hasilnya sekitar 20 sampai 40 KB,
 * jauh di bawah batas 200 KB, jadi server tidak butuh library gambar.
 */
export async function downscalePhoto(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const canvas = document.createElement('canvas')
  canvas.width = PHOTO_SIZE_PX
  canvas.height = PHOTO_SIZE_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.drawImage(
    bmp,
    (bmp.width - side) / 2,
    (bmp.height - side) / 2,
    side,
    side,
    0,
    0,
    PHOTO_SIZE_PX,
    PHOTO_SIZE_PX,
  )
  bmp.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.85),
  )
}
