import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CONNECT_MS, openLiveStream, SILENT_MS } from './live-stream'
import { isOverspeed, liveMe, useTablet } from './store'

class FakeSource {
  static all: FakeSource[] = []
  onmessage: ((m: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {
    FakeSource.all.push(this)
  }
  close() {
    this.closed = true
  }
}
const last = () => FakeSource.all.at(-1) as FakeSource
const h = { onMessage: vi.fn(), onUp: vi.fn(), onDown: vi.fn() }
let stop = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.stubGlobal('EventSource', FakeSource)
  FakeSource.all = []
  for (const f of Object.values(h)) f.mockClear()
  stop = openLiveStream('/x', h)
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('tersambung sesudah pesan pertama, bukan sesudah menyambung', () => {
  expect(h.onUp).not.toHaveBeenCalled()
  last().onmessage?.({ data: 'a' })
  last().onmessage?.({ data: 'b' })
  expect(h.onMessage).toHaveBeenCalledTimes(2)
  expect(h.onUp).toHaveBeenCalledOnce()
  expect(h.onUp).toHaveBeenCalledWith(false)
})

it('stream sunyi tanpa error: dianggap putus, lalu menyambung lagi', () => {
  last().onmessage?.({ data: 'a' })
  vi.advanceTimersByTime(SILENT_MS - 1)
  last().onmessage?.({ data: 'heartbeat' })
  vi.advanceTimersByTime(SILENT_MS - 1)
  expect(h.onDown).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(h.onDown).toHaveBeenCalledOnce()
  expect(last().closed).toBe(true)
  vi.advanceTimersByTime(2000)
  expect(FakeSource.all).toHaveLength(2)
  last().onmessage?.({ data: 'c' })
  expect(h.onUp).toHaveBeenLastCalledWith(true)
})

it('gagal menyambung terus: tidak pernah berhenti mencoba', () => {
  for (let i = 0; i < 6; i++) {
    last().onerror?.()
    vi.advanceTimersByTime(15_000)
  }
  expect(FakeSource.all).toHaveLength(7)
  // server menerima tapi tidak pernah mengirim apa pun
  vi.advanceTimersByTime(CONNECT_MS + 15_000)
  expect(FakeSource.all).toHaveLength(8)
})

it('sesudah ditutup tidak menyambung lagi', () => {
  last().onerror?.()
  stop()
  vi.advanceTimersByTime(60_000)
  expect(FakeSource.all).toHaveLength(1)
})

// bug lama: putus saat overspeed, speed terakhir tetap dianggap live dan bip tidak pernah berhenti
it('putus saat overspeed: overspeed berhenti, status terakhir tetap tersimpan', () => {
  const me = { id: 'DT-101', spd: 62, lim: 40, st: 'operating' } as never
  useTablet.setState({ connected: true, me })
  expect(isOverspeed(liveMe(useTablet.getState()))).toBe(true)
  useTablet.setState({ connected: false })
  expect(liveMe(useTablet.getState())).toBeNull()
  expect(isOverspeed(liveMe(useTablet.getState()))).toBe(false)
  expect(useTablet.getState().me).toBe(me)
})
