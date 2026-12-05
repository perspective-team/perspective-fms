import { ApiError, api } from '@/lib/api'

/** Jeda sebelum kirim ulang request yang gagal (3x). */
const RETRY_DELAYS_MS = [1000, 2000, 4000]

/** Jeda yang langsung berhenti (reject) saat upload dibatalkan. */
function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t)
      reject(signal?.reason)
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Putus jaringan / 5xx diulang 3x (jeda 1, 2, 4 detik); 4xx (mis. 409 PARTS_MISSING) langsung gagal. */
async function withRetry<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    try {
      return await run()
    } catch (e) {
      // batal saat request jalan: fetch gagal jadi ApiError NETWORK, kembalikan alasan batalnya
      signal?.throwIfAborted()
      const transient = e instanceof ApiError && (e.status === 0 || e.status >= 500)
      if (!transient || attempt >= RETRY_DELAYS_MS.length) throw e
      await sleep(RETRY_DELAYS_MS[attempt] as number, signal)
    }
  }
}

/**
 * Upload peta dasar per potongan 8 MB (di bawah batas body proxy Next): buat sesi, PUT berurutan, lalu `complete`.
 * Potongan dan `complete` diulang saat gagal sementara. Dibatalkan lewat `signal` = reject dengan alasan batal.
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
    await withRetry(
      () =>
        api(`/api/site/basemaps/${s.id}/parts/${n}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body,
          signal,
        }),
      signal,
    )
    const sent = Math.min(n * s.partSize, file.size)
    opts.onProgress(file.size > 0 ? Math.round((sent / file.size) * 100) : 100)
  }
  let retried = false
  await withRetry(async () => {
    try {
      await api(`/api/site/basemaps/${s.id}/complete`, { method: 'POST', signal })
    } catch (e) {
      // percobaan sebelumnya sudah commit tapi jawabannya hilang: upload memang sudah selesai
      if (retried && e instanceof ApiError && e.code === 'UPLOAD_CLOSED') return
      retried = true
      throw e
    }
  }, signal)
  return s.id
}
