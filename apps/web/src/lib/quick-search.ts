/** Cari cepat (Ctrl/Cmd K): pencocokan & urutan hasil, murni tanpa React supaya bisa dites. */

export type QuickGroup = 'menu' | 'unit' | 'operator' | 'fleet' | 'area'

export type QuickItem = {
  /** unik di seluruh daftar, juga dipakai sebagai id elemen opsi */
  id: string
  group: QuickGroup
  title: string
  subtitle?: string
  href: string
  /** teks tambahan yang ikut dicari (NIK, crew, model, material) */
  keywords?: (string | null | undefined)[]
}

export const GROUP_ORDER: readonly QuickGroup[] = ['menu', 'unit', 'operator', 'fleet', 'area']
export const PER_GROUP = 6

/** Huruf kecil, tanpa spasi/strip/titik/garis miring: "DT 103", "dt-103", "dt103" jadi sama. */
export function normalize(s: string): string {
  return s.toLowerCase().replace(/[\s\-_./]+/g, '')
}

/**
 * Skor cocok (kecil = lebih atas), null = tidak cocok. Setiap kata di kotak cari wajib ada di judul atau kata kunci.
 * 0 judul sama persis, 1 judul diawali kata cari, 2 kata kunci diawali kata cari, 3 cocok di tengah teks.
 */
export function score(query: string, item: QuickItem): number | null {
  const words = query.split(/\s+/).map(normalize).filter(Boolean)
  if (words.length === 0) return 0
  const title = normalize(item.title)
  const keys = (item.keywords ?? []).filter((k): k is string => !!k).map(normalize)
  const fields = [title, ...keys]
  if (!words.every((w) => fields.some((f) => f.includes(w)))) return null
  const whole = normalize(query)
  if (title === whole) return 0
  if (title.startsWith(whole)) return 1
  if (keys.some((k) => k === whole || k.startsWith(whole))) return 2
  return 3
}

export type QuickResult = { group: QuickGroup; items: QuickItem[] }

/** Hasil per grup (urutan GROUP_ORDER), maksimal `cap` per grup. Kotak cari kosong: semua menu, urutan rail. */
export function search(query: string, items: readonly QuickItem[], cap = PER_GROUP): QuickResult[] {
  if (normalize(query) === '') {
    const menu = items.filter((i) => i.group === 'menu')
    return menu.length ? [{ group: 'menu', items: menu }] : []
  }
  return GROUP_ORDER.flatMap((group) => {
    const ranked = items
      .filter((i) => i.group === group)
      .flatMap((i) => {
        const s = score(query, i)
        return s === null ? [] : [{ i, s }]
      })
      .sort((a, b) => a.s - b.s || a.i.title.length - b.i.title.length || a.i.title.localeCompare(b.i.title))
      .map((x) => x.i)
    const list = ranked.slice(0, cap)
    return list.length ? [{ group, items: list }] : []
  })
}
