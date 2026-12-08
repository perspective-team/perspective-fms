/**
 * Riwayat undo/redo Site Editor, murni (tanpa React) supaya bisa dites.
 * `past` = keadaan sebelum tiap langkah (terbaru di belakang), `future` = langkah yang sudah di-undo.
 */
export type History<T> = { past: T[]; future: T[] }

/** Batas langkah yang disimpan; yang paling lama dibuang. */
export const HISTORY_MAX = 50

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] })

/** Langkah baru dimulai dari keadaan `before`: masuk ke past, redo hangus. */
export function record<T>(h: History<T>, before: T, max = HISTORY_MAX): History<T> {
  return { past: [...h.past, before].slice(-max), future: [] }
}

/** Undo dari keadaan `now`: kembalikan keadaan sebelumnya, `now` masuk ke future. null = tidak ada yang di-undo. */
export function undo<T>(h: History<T>, now: T): { h: History<T>; value: T } | null {
  if (h.past.length === 0) return null
  const value = h.past[h.past.length - 1] as T
  return { h: { past: h.past.slice(0, -1), future: [now, ...h.future] }, value }
}

/** Redo dari keadaan `now`. null = tidak ada yang di-redo. */
export function redo<T>(h: History<T>, now: T): { h: History<T>; value: T } | null {
  if (h.future.length === 0) return null
  const [value, ...rest] = h.future as [T, ...T[]]
  return { h: { past: [...h.past, now], future: rest }, value }
}

/** Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z atau Ctrl+Y = redo, selain itu null. */
export function historyKey(e: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  const k = e.key.toLowerCase()
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo'
  if (k === 'y' && !e.shiftKey) return 'redo'
  return null
}
