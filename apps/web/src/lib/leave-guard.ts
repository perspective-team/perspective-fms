/** Halaman yang punya perubahan belum disimpan (`useUnsavedGuard`). Cuma ada di browser, paling banyak satu. */
let ask: ((go: () => void) => void) | null = null

/** Pasang penjaga; `fn` menerima aksi yang ditahan. Hasil: fungsi pelepasnya. */
export function setLeaveGuard(fn: (go: () => void) => void): () => void {
  ask = fn
  return () => {
    if (ask === fn) ask = null
  }
}

/** Jalankan aksi yang meninggalkan halaman, atau tanyakan dulu kalau ada perubahan belum disimpan. */
export function leavePage(go: () => void): void {
  if (ask) ask(go)
  else go()
}
