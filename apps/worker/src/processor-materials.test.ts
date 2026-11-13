// Event `materials_changed` memuat ulang material + payload. Tidak lewat dedupe ops: dua perubahan
// dalam satu detik jam site (ts sama) dua-duanya dimuat.
import type { Db } from '@fms/db'
import type { OpsEvent } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type Ctx, reloadMaterials, reloadRoads, reloadRules } from './context'
import type { Dispatch } from './dispatch'
import { resetTargetShift } from './kpi'
import { Processor } from './processor'
import type { DbWriter } from './writer'

vi.mock('./context', async (orig) => ({
  ...(await orig<typeof import('./context')>()),
  reloadMaterials: vi.fn(async () => {}),
  reloadRules: vi.fn(async () => {}),
  reloadGeofences: vi.fn(async () => {}),
  reloadRoads: vi.fn(async () => {}),
}))
vi.mock('./kpi', () => ({ resetTargetShift: vi.fn() }))

const TS = '2026-11-07T02:00:00.000Z'
const newProc = () =>
  new Processor({} as Ctx, {} as Db, {} as Redis, {} as DbWriter, {
    saveIntervalS: 5,
    log: { error: () => {} },
  })

beforeEach(() => vi.clearAllMocks())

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

  it('material/aturan berubah: memo target shift dikosongkan supaya target shift berjalan dibuat', async () => {
    const p = newProc()
    await p.handleOps({ type: 'materials_changed', ts: TS, actor: 'admin', code: 'KAPUR' })
    await p.handleOps({ type: 'rules_changed', ts: TS, actor: 'admin' })
    expect(resetTargetShift).toHaveBeenCalledTimes(2)
  })

  it('muat ulang gagal: tidak melempar (batch tetap jalan), event berikutnya tetap dimuat', async () => {
    vi.mocked(reloadMaterials).mockRejectedValueOnce(new Error('db putus'))
    const p = newProc()
    const ev = { type: 'materials_changed', ts: TS, actor: 'admin', code: 'KAPUR' } as const
    await expect(p.handleOps(ev)).resolves.toBeUndefined()
    await p.handleOps(ev)
    expect(reloadMaterials).toHaveBeenCalledTimes(2)
  })
})

describe('Processor dedupe event ops (ts sama saat jam dijeda)', () => {
  it('muat ulang idempoten tidak di-dedupe', async () => {
    const p = newProc()
    const reloadFleets = vi.fn(async () => {})
    const forceEvaluate = vi.fn()
    p.dispatch = {
      reloadFleets,
      forceEvaluate,
      evaluate: () => {},
      resetFromDb: async () => {},
    } as unknown as Dispatch
    const evs: OpsEvent[] = [
      { type: 'rules_changed', ts: TS, actor: 'a' },
      { type: 'fleet_changed', ts: TS, actor: 'a', fleetId: 'F1', active: true },
      { type: 'suggestion_evaluate', ts: TS, actor: 'a' },
    ]
    for (const e of [...evs, ...evs]) await p.handleOps(e)
    expect(reloadRules).toHaveBeenCalledTimes(2)
    expect(reloadFleets).toHaveBeenCalledTimes(2)
    expect(forceEvaluate).toHaveBeenCalledTimes(2)
  })

  it('order_acked beda order dan operator_session beda operator tidak saling menelan', async () => {
    const p = newProc()
    const onOrderAcked = vi.fn()
    p.dispatch = { onOrderAcked } as unknown as Dispatch
    await p.handleOps({ type: 'order_acked', ts: TS, actor: 'a', unitId: 'DT-101', orderId: 1 })
    await p.handleOps({ type: 'order_acked', ts: TS, actor: 'a', unitId: 'DT-101', orderId: 2 })
    expect(onOrderAcked).toHaveBeenCalledTimes(2)

    const u = { id: 'DT-101', sessionOperatorId: null, noOperator: false, simOperatorId: null }
    p.units.set('DT-101', u as unknown as Parameters<typeof p.units.set>[1])
    const base = { type: 'operator_session', ts: TS, actor: 'a', unitId: 'DT-101' } as const
    await p.handleOps({ ...base, operatorId: null, sessionId: 4, hold: true })
    await p.handleOps({ ...base, operatorId: 'OPR-1001', sessionId: 5 })
    expect(u.sessionOperatorId).toBe('OPR-1001')
  })
})

describe('Processor road_changed', () => {
  it('jalan berubah di Site Editor: jalan + locator dimuat ulang, dua kali kalau dua event', async () => {
    const sqlFake = {} as Db
    const ctx = {} as Ctx
    const p = new Processor(ctx, sqlFake, {} as Redis, {} as DbWriter, { saveIntervalS: 5 })
    const ev: OpsEvent = { type: 'road_changed', ts: TS, actor: 'dispatcher', segmentIds: ['E-001'] }
    await p.handleOps(ev)
    await p.handleOps(ev)
    expect(reloadRoads).toHaveBeenCalledTimes(2)
    expect(reloadRoads).toHaveBeenCalledWith(sqlFake, ctx)
  })
})
