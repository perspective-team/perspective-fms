import type { MaterialUsage } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import {
  fuelRatioUnit,
  materialLocks,
  nominalPayload,
  pickKpiMaterials,
  primaryWaste,
  shiftTargetsToEnsure,
  stripRatio,
  unitLabel,
} from './material'

describe('label satuan', () => {
  it('unitLabel dan fuelRatioUnit', () => {
    expect(unitLabel('TON')).toBe('ton')
    expect(unitLabel('BCM')).toBe('BCM')
    expect(unitLabel('WMT')).toBe('WMT')
    expect(fuelRatioUnit('BCM')).toBe('L/BCM')
  })
})

describe('stripRatio', () => {
  it('sama dengan rumus lama OB / COAL', () => {
    expect(
      stripRatio([
        { kind: 'waste', volume: 12000.5 },
        { kind: 'product', volume: 2000.25 },
      ]),
    ).toBe(12000.5 / 2000.25)
  })
  it('dua product dijumlah', () => {
    expect(
      stripRatio([
        { kind: 'waste', volume: 12000 },
        { kind: 'product', volume: 1500 },
        { kind: 'product', volume: 500 },
      ]),
    ).toBe(6)
  })
  it('product 0 jadi null', () => {
    expect(
      stripRatio([
        { kind: 'waste', volume: 100 },
        { kind: 'product', volume: 0 },
      ]),
    ).toBeNull()
  })
})

describe('pickKpiMaterials', () => {
  it('aktif, punya target atau aktual, maks 3 urut sort', () => {
    const rows = [
      { code: 'OB', active: true, sort: 1, target: 12500, actual: 0 },
      { code: 'COAL', active: true, sort: 2, target: 0, actual: 300 },
      { code: 'KAPUR', active: true, sort: 3, target: 1000, actual: 0 },
      { code: 'LIM', active: true, sort: 4, target: 500, actual: 0 },
      { code: 'SAP', active: false, sort: 0, target: 900, actual: 0 },
      { code: 'BATU', active: true, sort: 5, target: 0, actual: 0 },
    ]
    expect(pickKpiMaterials([...rows].reverse()).map((r) => r.code)).toEqual(['OB', 'COAL', 'KAPUR'])
  })
})

describe('primaryWaste', () => {
  it('lewati waste nonaktif', () => {
    const rows = [
      { code: 'A', kind: 'waste' as const, sort: 0, active: false },
      { code: 'COAL', kind: 'product' as const, sort: 1 },
      { code: 'OB', kind: 'waste' as const, sort: 2, isActive: true },
    ]
    expect(primaryWaste(rows)?.code).toBe('OB')
  })
  it('tanpa waste null', () => {
    expect(primaryWaste([{ code: 'COAL', kind: 'product', sort: 1 }])).toBeNull()
  })
})

describe('nominalPayload', () => {
  const rows = [
    { modelId: 'HD785-7', materialCode: 'OB', payload: 40 },
    { modelId: 'HD465-7R', materialCode: 'OB', payload: 24 },
    { modelId: 'FMX440-8x4', materialCode: 'COAL', payload: 30 },
  ]
  it('pasangan persis', () => {
    expect(nominalPayload(rows, 'HD785-7', 'OB')).toEqual({ payload: 40, source: 'exact' })
  })
  it('jatuh ke payload pertama model', () => {
    expect(nominalPayload(rows, 'HD785-7', 'COAL')).toEqual({ payload: 40, source: 'model_first' })
  })
  it('tidak ada sama sekali', () => {
    expect(nominalPayload(rows, 'PC2000-8', 'OB')).toEqual({ payload: 0, source: 'none' })
  })
})

describe('materialLocks', () => {
  const zero: MaterialUsage = {
    fleets: 0,
    activeFleetIds: [],
    geofences: 0,
    cycles: 0,
    cycles30d: 0,
    targets: 0,
  }
  it('belum dipakai', () => {
    expect(materialLocks(zero)).toEqual({ unitKindLocked: false, deletable: true })
  })
  it('punya ritase', () => {
    expect(materialLocks({ ...zero, cycles: 5 })).toEqual({ unitKindLocked: true, deletable: false })
  })
  it('punya target', () => {
    expect(materialLocks({ ...zero, targets: 1 })).toEqual({ unitKindLocked: true, deletable: false })
  })
  it('cuma dipakai fleet', () => {
    expect(materialLocks({ ...zero, fleets: 1 })).toEqual({ unitKindLocked: false, deletable: false })
  })
})

describe('shiftTargetsToEnsure', () => {
  it('cuma material aktif yang ada dan target > 0', () => {
    expect(
      shiftTargetsToEnsure({ OB: 12500, COAL: 2000, KAPUR: 1000, LIM: 0, GONE: 5 }, [
        { code: 'OB', isActive: true },
        { code: 'COAL', isActive: true },
        { code: 'KAPUR', isActive: false },
        { code: 'LIM', isActive: true },
      ]),
    ).toEqual({ OB: 12500, COAL: 2000 })
  })
})
