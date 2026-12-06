type Text = string | null | undefined

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
// tanpa spasi dan tanda hubung: "dt103" ketemu DT-103
const compact = (s: string) => s.toLowerCase().replace(/[\s-]+/g, '')

/**
 * Cocok kalau kata cari ada di salah satu teks (tanpa beda huruf besar, spasi dirapikan,
 * spasi/tanda hubung boleh beda). Kosong = semua.
 */
export function matchesText(q: string, fields: readonly Text[]): boolean {
  const needle = norm(q)
  if (!needle) return true
  const tight = compact(needle)
  return fields.some(
    (f) => f != null && (norm(f).includes(needle) || (!!tight && compact(f).includes(tight))),
  )
}

/**
 * Truk yang tampil di kartu fleet saat dicari: fleet cocok = semua truknya,
 * cuma truk yang cocok = truk itu saja, tidak ada yang cocok = null (kartu disembunyikan).
 */
export function filterFleetTrucks<T>(
  q: string,
  fleetFields: readonly Text[],
  trucks: readonly T[],
  truckFields: (t: T) => readonly Text[],
): T[] | null {
  if (matchesText(q, fleetFields)) return [...trucks]
  const hit = trucks.filter((t) => matchesText(q, truckFields(t)))
  return hit.length ? hit : null
}
