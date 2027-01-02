/** Cocok kalau semua kata di kotak cari ada di salah satu teks (huruf besar/kecil diabaikan). */
export function matchesQuery(q: string, ...texts: (string | number | null | undefined)[]): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = texts
    .filter((t) => t != null)
    .join(' ')
    .toLowerCase()
  return words.every((w) => hay.includes(w))
}
