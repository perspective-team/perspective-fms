import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { MAX_BACKLOG, sseResponse } = await import('./sse')

describe('sseResponse', () => {
  it('memutus klien yang tidak membaca setelah antrian melewati batas, lalu melepas langganan', async () => {
    const cleanup = vi.fn()
    const ref: { send?: (d: string) => void } = {}
    const res = sseResponse(new Request('http://x'), (s) => {
      ref.send = s
      return cleanup
    })
    await vi.waitFor(() => expect(ref.send).toBeDefined())
    const chunk = 'x'.repeat(16 * 1024)
    for (let i = 0; i < (MAX_BACKLOG / chunk.length) * 2; i++) ref.send?.(chunk)
    expect(cleanup).toHaveBeenCalledTimes(1)
    // sisa antrian masih bisa dibaca sampai habis, lalu stream selesai
    const reader = res.body?.getReader()
    let done = false
    while (!done) done = (await reader?.read())?.done ?? true
  })

  it('klien yang membaca tidak diputus', async () => {
    const cleanup = vi.fn()
    const ref: { send?: (d: string) => void } = {}
    const res = sseResponse(new Request('http://x'), (s) => {
      ref.send = s
      return cleanup
    })
    await vi.waitFor(() => expect(ref.send).toBeDefined())
    const reader = res.body?.getReader()
    for (let i = 0; i < 200; i++) {
      ref.send?.('x'.repeat(16 * 1024))
      await reader?.read()
    }
    expect(cleanup).not.toHaveBeenCalled()
    await reader?.cancel()
  })
})
