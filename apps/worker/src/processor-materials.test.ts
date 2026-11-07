// Event `materials_changed` memuat ulang material + payload. Tidak lewat dedupe ops: dua perubahan
// dalam satu detik jam site (ts sama) dua-duanya dimuat.
import type { Db } from '@fms/db'
import type { Redis } from '@fms/shared/redis'
import { describe, expect, it, vi } from 'vitest'
import { type Ctx, reloadMaterials } from './context'
import { Processor } from './processor'
import type { DbWriter } from './writer'

vi.mock('./context', async (orig) => ({
  ...(await orig<typeof import('./context')>()),
  reloadMaterials: vi.fn(async () => {}),
}))

describe('Processor materials_changed', () => {
  it('dua event dengan ts sama dua-duanya memuat ulang', async () => {
    const sqlFake = {} as Db
    const ctx = {} as Ctx
    const p = new Processor(ctx, sqlFake, {} as Redis, {} as DbWriter, { saveIntervalS: 5 })
    const ev = {
      type: 'materials_changed',
      ts: '2026-11-07T02:00:00.000Z',
      actor: 'admin',
      code: 'KAPUR',
    } as const
    await p.handleOps(ev)
    await p.handleOps(ev)
    expect(reloadMaterials).toHaveBeenCalledTimes(2)
    expect(reloadMaterials).toHaveBeenCalledWith(sqlFake, ctx)
  })
})
