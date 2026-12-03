import { LocalProjection } from './geo'

/** Kotak lon/lat: [barat, selatan, timur, utara]. */
export type Bounds = [number, number, number, number]

/** Kotak yang masih dianggap wilayah Indonesia; di luar ini hampir pasti salah georeferensi. */
const REGION: Bounds = [95, -11.5, 141.5, 6.5]
/** Batas luas peta dasar (km persegi); drone satu site biasanya di bawah 50. */
const MAX_AREA_KM2 = 400

/** Kenali tipe file dari byte awal (bukan dari nama/ekstensi): PDF atau TIFF/BigTIFF. */
export function sniffMapFile(head: Uint8Array): 'pdf' | 'tiff' | null {
  const is = (sig: number[]) => head.length >= sig.length && sig.every((v, i) => head[i] === v)
  if (is([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf' // %PDF-
  // II*\0 / II+\0 (little endian, klasik / BigTIFF), MM\0* / MM\0+ (big endian)
  if (is([0x49, 0x49, 0x2a, 0x00]) || is([0x49, 0x49, 0x2b, 0x00])) return 'tiff'
  if (is([0x4d, 0x4d, 0x00, 0x2a]) || is([0x4d, 0x4d, 0x00, 0x2b])) return 'tiff'
  return null
}

/** Cek bounds hasil baca georeferensi: harus di wilayah Indonesia dan luasnya wajar. */
export function checkExtent(b: Bounds): 'ok' | 'AREA_TOO_LARGE' | 'OUT_OF_REGION' {
  const [w, s, e, n] = b
  if (![w, s, e, n].every(Number.isFinite) || w >= e || s >= n) return 'OUT_OF_REGION'
  if (w < REGION[0] || s < REGION[1] || e > REGION[2] || n > REGION[3]) return 'OUT_OF_REGION'
  const p = new LocalProjection([(w + e) / 2, (s + n) / 2])
  const a = p.toXY(w, s)
  const c = p.toXY(e, n)
  const km2 = (Math.abs(c.x - a.x) * Math.abs(c.y - a.y)) / 1e6
  return km2 > MAX_AREA_KM2 ? 'AREA_TOO_LARGE' : 'ok'
}

/** Zoom terdalam yang masih ada isinya untuk resolusi `metersPerPixel` di lintang `lat`. Dibatasi 14..20. */
export function maxZoomFor(metersPerPixel: number, lat: number): number {
  const z = Math.ceil(Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180)) / metersPerPixel))
  return Math.min(20, Math.max(14, z))
}

/** Baris tile XYZ (y dari atas) ke baris TMS (y dari bawah), dan sebaliknya. */
export function tmsRow(z: number, y: number): number {
  return 2 ** z - 1 - y
}

/** Gabung dua bounds lalu lebarkan `pad` derajat; hasil format `fitBounds` MapLibre. */
export function unionBounds(a: Bounds, b: Bounds | null, pad: number): [[number, number], [number, number]] {
  const [w, s, e, n] = b
    ? ([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as Bounds)
    : a
  return [
    [w - pad, s - pad],
    [e + pad, n + pad],
  ]
}
