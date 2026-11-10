import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDebouncer } from './event-refetch'

describe('createDebouncer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('36 trigger dalam 100 ms: sekali setelah 1000 ms', () => {
    const fn = vi.fn()
    const d = createDebouncer(fn, 1000)
    for (let i = 0; i < 36; i++) {
      d.trigger()
      vi.advanceTimersByTime(100 / 36)
    }
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(1)
    d.trigger()
    vi.advanceTimersByTime(1000)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('ledakan panjang tetap paling banyak sekali per jendela', () => {
    const fn = vi.fn()
    const d = createDebouncer(fn, 1000)
    for (let i = 0; i < 50; i++) {
      d.trigger()
      vi.advanceTimersByTime(100)
    }
    // 5 detik ledakan terus-menerus: tidak menunggu ledakan selesai, maks satu per detik
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(4)
    expect(fn.mock.calls.length).toBeLessThanOrEqual(5)
  })

  it('cancel sebelum jatuh tempo: tidak terpanggil', () => {
    const fn = vi.fn()
    const d = createDebouncer(fn, 1000)
    d.trigger()
    vi.advanceTimersByTime(500)
    d.cancel()
    vi.advanceTimersByTime(2000)
    expect(fn).not.toHaveBeenCalled()
  })
})
