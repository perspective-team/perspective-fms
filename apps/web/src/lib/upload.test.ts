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
})
