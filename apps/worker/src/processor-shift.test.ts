// Event `shift_schedule_changed` memuat ulang jadwal shift tanpa mengirim ulang `cmd:sim`
// (web sudah mengirimnya).
import type { Db } from '@fms/db'
import { channelsFor } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { describe, expect, it, vi } from 'vitest'
import type { Ctx } from './context'
import { Processor } from './processor'
import { loadScheduleIntoProcess } from './shift-schedule'
import type { DbWriter } from './writer'

vi.mock('./shift-schedule', () => ({ loadScheduleIntoProcess: vi.fn(async () => []) }))

const channels = channelsFor('bka')

describe('Processor shift_schedule_changed', () => {
  it('muat ulang jadwal dengan notifySim false', async () => {
    const sqlFake = {} as Db
    const redisFake = {} as Redis
    const p = new Processor({} as Ctx, sqlFake, redisFake, {} as DbWriter, { channels, saveIntervalS: 5 })
    await p.handleOps({ type: 'shift_schedule_changed', ts: '2026-11-07T02:00:00.000Z', actor: 'developer' })
    expect(loadScheduleIntoProcess).toHaveBeenCalledWith(sqlFake, redisFake, { channels, notifySim: false })
  })

  it('dua perubahan di jam simulasi yang sama (jam dijeda) dua-duanya dimuat', async () => {
    vi.mocked(loadScheduleIntoProcess).mockClear()
    const p = new Processor({} as Ctx, {} as Db, {} as Redis, {} as DbWriter, { channels, saveIntervalS: 5 })
    const ev = { type: 'shift_schedule_changed', ts: '2026-11-07T02:00:00.000Z', actor: 'developer' } as const
    await p.handleOps(ev)
    await p.handleOps(ev)
    expect(loadScheduleIntoProcess).toHaveBeenCalledTimes(2)
  })
})
