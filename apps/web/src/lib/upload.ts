import { ApiError, api } from '@/lib/api'

/** Jeda sebelum kirim ulang potongan yang gagal (3x). */
const RETRY_DELAYS_MS = [1000, 2000, 4000]

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Upload peta dasar per potongan 8 MB (di bawah batas body proxy Next): buat sesi, PUT berurutan, lalu `complete`.
 * Potongan yang putus jaringan / 5xx diulang 3x (jeda 1, 2, 4 detik); 4xx langsung gagal. Mengembalikan id peta.
 */
export async function uploadInParts(
  file: File,
  opts: { name: string; onProgress(pct: number): void; signal?: AbortSignal },
): Promise<string> {
  const { signal } = opts
  const s = await api<{ id: string; partSize: number; partsTotal: number }>('/api/site/basemaps', {
    method: 'POST',
    json: { name: opts.name, fileName: file.name, bytes: file.size },
    signal,
  })
  for (let n = 1; n <= s.partsTotal; n++) {
    const body = file.slice((n - 1) * s.partSize, n * s.partSize)
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted()
      try {
        await api(`/api/site/basemaps/${s.id}/parts/${n}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body,
          signal,
        })
        break
      } catch (e) {
        const transient = e instanceof ApiError && (e.status === 0 || e.status >= 500)
        if (!transient || attempt >= RETRY_DELAYS_MS.length || signal?.aborted) throw e
        await sleep(RETRY_DELAYS_MS[attempt] as number)
      }
    }
    opts.onProgress(Math.round((Math.min(n * s.partSize, file.size) / file.size) * 100))
  }
  await api(`/api/site/basemaps/${s.id}/complete`, { method: 'POST', signal })
  return s.id
}
