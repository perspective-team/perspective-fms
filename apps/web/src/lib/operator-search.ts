/**
 * Cari operator di daftar login tablet: tiap kata ketikan harus ada di nama atau NIK (tanpa beda huruf besar).
 * Kurang dari 2 huruf belum mencari, supaya daftar tidak langsung penuh.
 */
export function searchOperators<T extends { name: string; employeeNo: string | null }>(
  list: readonly T[],
  q: string,
  max = 6,
): T[] {
  const needle = q.toLowerCase().replace(/\s+/g, ' ').trim()
  if (needle.replace(/\s/g, '').length < 2) return []
  const words = needle.split(' ')
  const out: T[] = []
  for (const o of list) {
    const hay = `${o.name} ${o.employeeNo ?? ''}`.toLowerCase()
    if (words.every((w) => hay.includes(w))) out.push(o)
    if (out.length >= max) break
  }
  return out
}
