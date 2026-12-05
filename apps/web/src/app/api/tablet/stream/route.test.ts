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
let listener: ((ev: unknown, raw: string, unitId: string | null) => void) | null = null
vi.mock('@/server/realtime/hub', () => ({
  hub: {
    subscribe: (fn: typeof listener) => {
      listener = fn
      return unsubscribe
    },
  },
}))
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

describe('SSE tablet: broadcast site_changed', () => {
  it('kind road diteruskan, kind geofence tidak', async () => {
    active.mockResolvedValue(true)
    const res = await GET(new Request('http://x/api/tablet/stream'))
    const reader = res.body?.getReader()
    if (!reader) throw new Error('tanpa body')
    await reader.read() // retry
    await vi.waitFor(() => expect(listener).not.toBeNull())
    const road = { type: 'site_changed', data: { kind: 'road' } }
    const geo = { type: 'site_changed', data: { kind: 'geofence' } }
    listener?.(geo, JSON.stringify(geo), null)
    listener?.(road, JSON.stringify(road), null)
    const { value } = await reader.read()
    const text = new TextDecoder().decode(value)
    expect(text).toContain('"road"')
    expect(text).not.toContain('"geofence"')
    await reader.cancel()
  })

  it('kind timezone diteruskan (jam tablet ikut zona baru)', async () => {
    active.mockResolvedValue(true)
    const res = await GET(new Request('http://x/api/tablet/stream'))
    const reader = res.body?.getReader()
    if (!reader) throw new Error('tanpa body')
    await reader.read() // retry
    await vi.waitFor(() => expect(listener).not.toBeNull())
    const tz = { type: 'site_changed', data: { kind: 'timezone' } }
    listener?.(tz, JSON.stringify(tz), null)
    const { value } = await reader.read()
    expect(new TextDecoder().decode(value)).toContain('"timezone"')
    await reader.cancel()
  })

  it('kind basemap diteruskan (peta tablet ambil ulang peta dasar)', async () => {
    active.mockResolvedValue(true)
    const res = await GET(new Request('http://x/api/tablet/stream'))
    const reader = res.body?.getReader()
    if (!reader) throw new Error('tanpa body')
    await reader.read() // retry
    await vi.waitFor(() => expect(listener).not.toBeNull())
    // status konversi saja (peta aktif tetap) tidak diteruskan
    const st = { type: 'site_changed', data: { kind: 'basemap_status', id: 'BM-0002' } }
    const bm = { type: 'site_changed', data: { kind: 'basemap', id: 'BM-0001' } }
    listener?.(st, JSON.stringify(st), null)
    listener?.(bm, JSON.stringify(bm), null)
    const { value } = await reader.read()
    const text = new TextDecoder().decode(value)
    expect(text).toContain('"basemap"')
    expect(text).not.toContain('basemap_status')
    await reader.cancel()
  })
})
