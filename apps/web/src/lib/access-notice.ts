/**
 * Aturan murni pemberitahuan hak akses di klien yang sedang terbuka (`AccessWatcher`):
 * menu berubah, menu yang dicabut, dan jenis pesan saat halaman ditolak (`?denied=`).
 */

/** Kunci sessionStorage: menu terakhir yang dilihat pengguna ini di site ini. */
export const ACCESS_SEEN_KEY = (siteId: string, userId: string) => `fms.access.${siteId}.${userId}`
/** Kunci sessionStorage: menu yang pernah dicabut selama sesi tab ini. */
export const ACCESS_REVOKED_KEY = (siteId: string, userId: string) => `fms.access.revoked.${siteId}.${userId}`

/** Bandingkan menu lama dan baru (urutan diabaikan). `prev` null = belum pernah dilihat, tidak dianggap berubah. */
export function compareMenuKeys(
  prev: readonly string[] | null,
  next: readonly string[],
): { changed: boolean; removed: string[] } {
  if (prev === null) return { changed: false, removed: [] }
  const removed = prev.filter((k) => !next.includes(k))
  const added = next.filter((k) => !prev.includes(k))
  return { changed: removed.length > 0 || added.length > 0, removed }
}

/** Daftar menu dicabut: gabungan lama + baru, dikurangi menu yang sekarang diberikan lagi. */
export function mergeRevoked(
  revoked: readonly string[],
  removed: readonly string[],
  next: readonly string[],
): string[] {
  return [...new Set([...revoked, ...removed])].filter((k) => !next.includes(k))
}

/** Pesan halaman ditolak: menu yang baru dicabut, atau menu yang memang tidak pernah dimiliki. */
export function deniedNotice(key: string, revoked: readonly string[]): 'revoked' | 'never' {
  return revoked.includes(key) ? 'revoked' : 'never'
}
