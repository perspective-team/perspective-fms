/** Site mana yang sedang di Sites overview. Murni, supaya angka kartu yang menyala selalu sama dengan yang tampil. */
export type Selection = { on: string[]; auto: boolean }

export const MAX_CARDS = 3
const inOrder = (all: string[], ids: string[]) => all.filter((id) => ids.includes(id))

/** Sesuaikan dengan site yang boleh dibuka sekarang. Kosong = kartu sebanyak mungkin. */
export function fit(s: Selection, all: string[]): Selection {
  const known = s.on.filter((id) => all.includes(id)).slice(0, MAX_CARDS)
  const on = known.length > 0 ? known : all.slice(0, MAX_CARDS)
  // semua site sudah tampil: tidak ada yang bergantian
  return { on, auto: s.auto && on.length < all.length }
}

/** Isi `localStorage` yang rusak dibaca sebagai belum pernah memilih. */
export function restore(raw: string | null): Selection {
  try {
    const v = JSON.parse(raw ?? '') as Partial<Selection> | null
    if (Array.isArray(v?.on)) return { on: v.on, auto: v.auto === true }
  } catch {}
  return { on: [], auto: false }
}

export function setCount(s: Selection, n: number, all: string[]): Selection {
  if (n < s.on.length) return { ...s, on: s.on.slice(0, n) }
  const more = all.filter((id) => !s.on.includes(id)).slice(0, n - s.on.length)
  return fit({ ...s, on: inOrder(all, [...s.on, ...more]) }, all)
}

/** Satu kartu: pindah ke site itu. Lebih: tambah atau buang; kalau sudah penuh, kartu terakhir yang diganti. */
export function toggleSite(s: Selection, id: string, all: string[]): Selection {
  if (s.on.length === 1) return { on: [id], auto: false }
  if (s.on.includes(id)) return { on: s.on.filter((x) => x !== id), auto: false }
  return { on: inOrder(all, [...s.on.slice(0, MAX_CARDS - 1), id]), auto: false }
}

/** Giliran berikutnya, sebanyak kartu yang tampil, berputar ke awal. */
export function rotate(s: Selection, all: string[]): Selection {
  const from = all.indexOf(s.on[0] ?? '') + s.on.length
  return { ...s, on: s.on.map((_, i) => all[(from + i) % all.length] as string) }
}
