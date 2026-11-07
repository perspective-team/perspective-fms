// reloadMaterials (DB, di dalam withRollback) + payloadFor / defaultMaterialCode (tanpa DB).
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type Ctx, defaultMaterialCode, type MaterialInfo, payloadFor, reloadMaterials } from './context'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const mat = (code: string, kind: 'waste' | 'product', sort: number): MaterialInfo => ({
  code,
  name: code,
  kind,
  unit: kind === 'waste' ? 'BCM' : 'TON',
  densityTPerBcm: null,
  color: 'chart-1',
  sort,
  isActive: true,
  updatedAt: null,
  updatedBy: null,
})

describe('payloadFor', () => {
  it('fallback payload pertama model, peringatan sekali per pasangan', () => {
    const warn = vi.fn()
    const ctx = {
      materials: new Map(),
      payloads: [{ modelId: 'HD785-7', materialCode: 'OB', payload: 40 }],
      log: { warn },
    } as unknown as Ctx
    expect(payloadFor(ctx, 'HD785-7', 'OB')).toBe(40)
    expect(payloadFor(ctx, 'HD785-7', 'COAL')).toBe(40)
    expect(payloadFor(ctx, 'HD785-7', 'COAL')).toBe(40)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      { modelId: 'HD785-7', materialCode: 'COAL', source: 'model_first' },
      expect.any(String),
    )
  })

  it('defaultMaterialCode: waste utama', () => {
    const ctx = {
      materials: new Map([
        ['COAL', mat('COAL', 'product', 1)],
        ['OB', mat('OB', 'waste', 2)],
      ]),
    } as unknown as Ctx
    expect(defaultMaterialCode(ctx)).toBe('OB')
  })

  it('defaultMaterialCode tanpa waste: material pertama urut sort', () => {
    const ctx = {
      materials: new Map([
        ['SAP', mat('SAP', 'product', 3)],
        ['LIM', mat('LIM', 'product', 2)],
      ]),
    } as unknown as Ctx
    expect(defaultMaterialCode(ctx)).toBe('LIM')
  })
})

describe.skipIf(skip)('reloadMaterials', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('material + payload baru langsung dipakai', async () => {
    await withRollback(async (sql) => {
      await sql`INSERT INTO material (code, name, unit, kind, sort, color) VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3')`
      await sql`INSERT INTO model_payload (model_id, material_code, payload) VALUES ('HD785-7', 'KAPUR', 33)`
      const warn = vi.fn()
      const ctx = { materials: new Map(), payloads: [], log: { warn } } as unknown as Ctx
      await reloadMaterials(sql, ctx)
      expect(ctx.materials.get('KAPUR')?.kind).toBe('product')
      expect(payloadFor(ctx, 'HD785-7', 'KAPUR')).toBe(33)
      expect(warn).not.toHaveBeenCalled()
    })
  })
})
