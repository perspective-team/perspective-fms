import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadInParts } from './upload'

const MB = 1024 * 1024

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(status < 400 ? { data } : { error: data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('uploadInParts', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('20 MB = 3 PUT 8/8/4 MB berurutan, potongan gagal sekali diulang, progres sampai 100, complete sekali', async () => {
    vi.useFakeTimers()
    const puts: { n: number; size: number }[] = []
    const calls: string[] = []
    let failedOnce = false
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`)
      if (url === '/api/site/basemaps') {
        expect(JSON.parse(init.body as string)).toEqual({
          name: 'Peta Mei',
          fileName: 'mei.pdf',
          bytes: 20 * MB,
        })
        return json({ id: 'BM-0001', partSize: 8 * MB, partsTotal: 3 }, 201)
      }
      const part = url.match(/\/parts\/(\d+)$/)
      if (part) {
        const n = Number(part[1])
        if (n === 2 && !failedOnce) {
          failedOnce = true
          return json({ code: 'INTERNAL', message: 'x' }, 500)
        }
        puts.push({ n, size: (init.body as Blob).size })
        return json({ received: [n] })
      }
      if (url.endsWith('/complete')) return json({ id: 'BM-0001', status: 'queued' })
      throw new Error(`tak terduga: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const progress: number[] = []
    const file = new File([new Uint8Array(20 * MB)], 'mei.pdf')
    const done = uploadInParts(file, { name: 'Peta Mei', onProgress: (p) => progress.push(p) })
    await vi.runAllTimersAsync()

    await expect(done).resolves.toBe('BM-0001')
    expect(puts).toEqual([
      { n: 1, size: 8 * MB },
      { n: 2, size: 8 * MB },
      { n: 3, size: 4 * MB },
    ])
    expect(calls.filter((c) => c.endsWith('/parts/2'))).toHaveLength(2)
    expect(calls.filter((c) => c.endsWith('/complete'))).toEqual(['POST /api/site/basemaps/BM-0001/complete'])
    expect(progress.at(-1)).toBe(100)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
  })

  it('4xx tidak diulang dan complete tidak dipanggil', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url === '/api/site/basemaps') return json({ id: 'BM-0002', partSize: 8 * MB, partsTotal: 1 }, 201)
        return json({ code: 'FILE_TYPE', message: 'File harus PDF' }, 415)
      }),
    )
    const file = new File([new Uint8Array(1000)], 'a.pdf')
    await expect(uploadInParts(file, { name: 'A', onProgress: () => {} })).rejects.toThrow('File harus PDF')
    expect(calls).toEqual(['/api/site/basemaps', '/api/site/basemaps/BM-0002/parts/1'])
  })

  /** Sesi 1 potongan; `complete` dijawab berurutan dari `completes`. */
  function stubSession(completes: Response[]) {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url === '/api/site/basemaps') return json({ id: 'BM-0003', partSize: 8 * MB, partsTotal: 1 }, 201)
        if (url.endsWith('/parts/1')) return json({ received: [1] })
        return completes.shift() ?? json({ code: 'X', message: 'habis' }, 500)
      }),
    )
    return calls
  }
  const isComplete = (c: string) => c.endsWith('/complete')

  it('complete gagal sementara (5xx) diulang sekali lalu berhasil', async () => {
    vi.useFakeTimers()
    const calls = stubSession([
      json({ code: 'INTERNAL', message: 'x' }, 503),
      json({ id: 'BM-0003', status: 'queued' }),
    ])
    const done = uploadInParts(new File([new Uint8Array(10)], 'a.pdf'), { name: 'A', onProgress: () => {} })
    await vi.runAllTimersAsync()
    await expect(done).resolves.toBe('BM-0003')
    expect(calls.filter(isComplete)).toHaveLength(2)
  })

  it('complete diulang lalu 409 UPLOAD_CLOSED = sukses (percobaan pertama sudah commit)', async () => {
    vi.useFakeTimers()
    const calls = stubSession([
      json({ code: 'NETWORK', message: 'x' }, 502),
      json({ code: 'UPLOAD_CLOSED', message: 'Upload peta ini sudah selesai.' }, 409),
    ])
    const done = uploadInParts(new File([new Uint8Array(10)], 'a.pdf'), { name: 'A', onProgress: () => {} })
    await vi.runAllTimersAsync()
    await expect(done).resolves.toBe('BM-0003')
    expect(calls.filter(isComplete)).toHaveLength(2)
  })

  it('complete 409 UPLOAD_CLOSED di percobaan pertama tetap gagal', async () => {
    stubSession([json({ code: 'UPLOAD_CLOSED', message: 'Upload peta ini sudah selesai.' }, 409)])
    await expect(
      uploadInParts(new File([new Uint8Array(10)], 'a.pdf'), { name: 'A', onProgress: () => {} }),
    ).rejects.toThrow('Upload peta ini sudah selesai')
  })

  it('complete 409 PARTS_MISSING tidak diulang', async () => {
    const calls = stubSession([
      json({ code: 'PARTS_MISSING', message: 'Potongan file belum lengkap: 1.' }, 409),
    ])
    await expect(
      uploadInParts(new File([new Uint8Array(10)], 'a.pdf'), { name: 'A', onProgress: () => {} }),
    ).rejects.toThrow('Potongan file belum lengkap')
    expect(calls.filter(isComplete)).toHaveLength(1)
  })

  it('dibatalkan saat jeda ulang: langsung reject AbortError, tidak ada request lagi', async () => {
    vi.useFakeTimers()
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url === '/api/site/basemaps') return json({ id: 'BM-0004', partSize: 8 * MB, partsTotal: 1 }, 201)
        return json({ code: 'INTERNAL', message: 'x' }, 500)
      }),
    )
    const ctrl = new AbortController()
    const done = uploadInParts(new File([new Uint8Array(10)], 'a.pdf'), {
      name: 'A',
      onProgress: () => {},
      signal: ctrl.signal,
    })
    const settled = done.catch((e: unknown) => e)
    // potongan 1 gagal, upload menunggu jeda 1 detik
    await vi.advanceTimersByTimeAsync(10)
    expect(calls).toHaveLength(2)
    ctrl.abort()
    const err = await settled
    expect((err as DOMException).name).toBe('AbortError')
    await vi.runAllTimersAsync()
    expect(calls).toHaveLength(2)
  })

  it('file 0 byte: progres 100, bukan NaN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/site/basemaps'
          ? json({ id: 'BM-0005', partSize: 8 * MB, partsTotal: 1 }, 201)
          : json({ received: [1] }),
      ),
    )
    const progress: number[] = []
    await uploadInParts(new File([], 'a.pdf'), { name: 'A', onProgress: (p) => progress.push(p) })
    expect(progress).toEqual([100])
  })
})
