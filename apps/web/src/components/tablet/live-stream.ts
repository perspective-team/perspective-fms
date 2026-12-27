/** Sambungan SSE tablet: sambung ulang dengan jeda, dan jaga sunyi (sinyal hilang diam-diam tidak memicu `onerror`). */

/** Server mengirim `heartbeat` tiap 5 detik: dua kali terlewat = putus. */
export const SILENT_MS = 12_000
/** Batas menunggu pesan pertama sesudah menyambung (sinyal pelan). */
export const CONNECT_MS = 30_000

type Handlers = {
  onMessage: (data: string) => void
  /** pesan pertama sesudah menyambung sudah diolah; `again` = pernah tersambung sebelumnya */
  onUp: (again: boolean) => void
  /** putus atau gagal menyambung (bisa berkali-kali) */
  onDown: () => void
}

/** Buka stream dan jaga terus. Kembalian: fungsi penutup. */
export function openLiveStream(url: string, h: Handlers): () => void {
  let es: EventSource | null = null
  let watch: ReturnType<typeof setTimeout> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let tries = 0
  let up = false
  let everUp = false

  const guard = (ms: number) => {
    clearTimeout(watch)
    watch = setTimeout(lost, ms)
  }
  function lost() {
    es?.close()
    clearTimeout(watch)
    clearTimeout(retry)
    up = false
    tries++
    // jitter plus minus 50%: tablet tidak menyambung serentak setelah server restart (#39)
    retry = setTimeout(connect, Math.min(15_000, 1000 * 2 ** Math.min(tries, 4)) * (0.5 + Math.random()))
    h.onDown()
  }
  function connect() {
    clearTimeout(retry)
    es?.close()
    es = new EventSource(url)
    guard(CONNECT_MS)
    es.onmessage = (m) => {
      guard(SILENT_MS)
      h.onMessage(m.data)
      // baru dianggap tersambung sesudah datanya masuk: speed lama tidak sempat tampil sebagai live
      if (up) return
      up = true
      tries = 0
      h.onUp(everUp)
      everUp = true
    }
    es.onerror = lost
  }

  const online = () => up || connect()
  const win = typeof window === 'undefined' ? null : window
  win?.addEventListener('offline', lost)
  win?.addEventListener('online', online)
  connect()
  return () => {
    win?.removeEventListener('offline', lost)
    win?.removeEventListener('online', online)
    clearTimeout(watch)
    clearTimeout(retry)
    es?.close()
  }
}
