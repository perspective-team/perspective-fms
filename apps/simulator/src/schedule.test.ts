import { INITIAL_SCHEDULE, scheduleToWire } from '@fms/domain'
import { KEYS } from '@fms/shared'
import { describe, expect, it, vi } from 'vitest'
import { readSimSchedule } from './schedule'

const SA_WIRE = [
  ...scheduleToWire(INITIAL_SCHEDULE),
  {
    effectiveFrom: '2026-11-07T23:00:00.000Z',
    transitionStart: '2026-11-07T10:00:00.000Z',
    dsStart: '07:00',
    nsStart: '19:00',
    dsIshomaStart: '12:30',
    nsIshomaStart: '00:30',
  },
]

function fakeRedis(values: (string | null)[]) {
  const get = vi.fn(async () => (values.length > 1 ? (values.shift() ?? null) : (values[0] ?? null)))
  return { get }
}

describe('readSimSchedule', () => {
  it('JSON valid langsung jadi jadwal', async () => {
    const r = fakeRedis([JSON.stringify(SA_WIRE)])
    const s = await readSimSchedule(r, { waitMs: 0, pollMs: 0 })
    expect(s).toHaveLength(2)
    expect(s?.[1]?.effectiveFrom.toISOString()).toBe('2026-11-07T23:00:00.000Z')
    expect(r.get).toHaveBeenCalledWith(KEYS.shiftSchedule)
  })

  it('kosong dua kali lalu terisi: ditunggu', async () => {
    const r = fakeRedis([null, null, JSON.stringify(SA_WIRE)])
    const s = await readSimSchedule(r, { waitMs: 1000, pollMs: 10 })
    expect(s).toHaveLength(2)
    expect(r.get).toHaveBeenCalledTimes(3)
  })

  it('tetap kosong sampai batas tunggu: null', async () => {
    const r = fakeRedis([null])
    expect(await readSimSchedule(r, { waitMs: 50, pollMs: 10 })).toBeNull()
  })

  it('JSON rusak atau tidak lolos skema: null', async () => {
    expect(await readSimSchedule(fakeRedis(['{bukan json']), { waitMs: 0, pollMs: 0 })).toBeNull()
    expect(await readSimSchedule(fakeRedis(['[]']), { waitMs: 0, pollMs: 0 })).toBeNull()
  })
})
