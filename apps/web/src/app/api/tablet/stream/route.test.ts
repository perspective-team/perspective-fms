// SSE tablet berhenti kalau sesinya sudah ditutup (Shift selesai di tablet lain, login operator lain, timeout).
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const active = vi.fn(async (_id: number) => true)
const touch = vi.fn(async (_id: number) => {})
vi.mock('@/server/modules/tablet/tablet.service', () => ({
  requireTablet: async () => ({ unitId: 'DT-101', operatorId: 'OPR-1', sessionId: 7 }),
  touchTablet: (id: number) => touch(id),
}))
vi.mock('@/server/modules/tablet/tablet.repository', () => ({ sessionActive: (id: number) => active(id) }))
const unsubscribe = vi.fn()
vi.mock('@/server/realtime/hub', () => ({ hub: { subscribe: () => unsubscribe } }))
vi.mock('@/server/redis', () => ({ redis: () => ({ get: async () => null, hgetall: async () => ({}) }) }))

const { GET } = await import('./route')

afterEach(() => {
  vi.useRealTimers()
})

async function drain(res: Response): Promise<boolean> {
  const reader = res.body?.getReader()
  if (!reader) throw new Error('tanpa body')
  for (;;) {
    const { done } = await reader.read()
    if (done) return true
  }
}

describe('SSE tablet', () => {
  it('sesi masih aktif: tiap menit diperbarui, stream tetap jalan', async () => {
    vi.useFakeTimers()
    const res = await GET(new Request('http://x/api/tablet/stream'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(active).toHaveBeenCalledWith(7)
    expect(touch).toHaveBeenCalledWith(7)
    expect(unsubscribe).not.toHaveBeenCalled()
    await res.body?.cancel()
  })

  it('sesi sudah ditutup: stream ditutup dan langganan dilepas', async () => {
    vi.useFakeTimers()
    touch.mockClear()
    unsubscribe.mockClear()
    active.mockResolvedValue(false)
    const res = await GET(new Request('http://x/api/tablet/stream'))
    await vi.advanceTimersByTimeAsync(60_000)
    vi.useRealTimers()
    expect(await drain(res)).toBe(true)
    expect(touch).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalled()
  })
})
