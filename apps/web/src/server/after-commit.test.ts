import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const fake = { status: 'ready' }
vi.mock('@/server/redis', () => ({ redis: () => fake }))
const warn = vi.fn()
vi.mock('@/server/logger', () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }))

const { afterCommit } = await import('./after-commit')
const { readyRedis } = await import('./redis-ready')

describe('Redis mati tidak menahan request (#18)', () => {
  it('readyRedis: null kalau Redis tidak tersambung, supaya fallback jalan', () => {
    fake.status = 'reconnecting'
    expect(readyRedis()).toBeNull()
    fake.status = 'ready'
    expect(readyRedis()).toBe(fake)
  })

  it('afterCommit: kerja yang hang dilepas sesudah batas waktu dan dicatat', async () => {
    const t0 = Date.now()
    await afterCommit('kabar tes', () => new Promise(() => {}), 50)
    expect(Date.now() - t0).toBeLessThan(1_000)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('afterCommit: error dicatat, tidak dilempar', async () => {
    warn.mockClear()
    await afterCommit('kabar tes', async () => {
      throw new Error('redis')
    })
    expect(warn).toHaveBeenCalledOnce()
  })
})
