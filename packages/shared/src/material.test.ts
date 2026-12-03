import { describe, expect, it } from 'vitest'
import {
  MATERIAL_MSG,
  materialCodeSchema,
  materialCreateSchema,
  materialPatchSchema,
  unitAllowed,
} from './material'

const base = { code: 'KAPUR', name: 'Kapur', color: 'chart-3', sort: 3 } as const

describe('materialCodeSchema', () => {
  it('trim lalu huruf besar', () => {
    expect(materialCodeSchema.parse(' lim_2 ')).toBe('LIM_2')
  })
  it.each(['1AB', 'A', 'ABCDEFGHIJK', 'AB-C'])('menolak %s', (code) => {
    const r = materialCodeSchema.safeParse(code)
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe(MATERIAL_MSG.code)
  })
})

describe('materialCreateSchema', () => {
  it('waste WMT ditolak, issue di path unit', () => {
    const r = materialCreateSchema.safeParse({ ...base, kind: 'waste', unit: 'WMT' })
    expect(r.success).toBe(false)
    const issue = r.error?.issues.find((i) => i.path.join('.') === 'unit')
    expect(issue?.message).toBe(MATERIAL_MSG.unitKind)
  })
  it('product WMT lolos dengan default', () => {
    const r = materialCreateSchema.safeParse({ ...base, kind: 'product', unit: 'WMT' })
    expect(r.success).toBe(true)
    expect(r.data).toMatchObject({ isActive: true, payloads: [], densityTPerBcm: null })
  })
  it('payload 0 ditolak', () => {
    const r = materialCreateSchema.safeParse({
      ...base,
      kind: 'product',
      unit: 'TON',
      payloads: [{ modelId: 'HD785-7', payload: 0 }],
    })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe(MATERIAL_MSG.payload)
  })
  it('model dobel ditolak', () => {
    const r = materialCreateSchema.safeParse({
      ...base,
      kind: 'product',
      unit: 'TON',
      payloads: [
        { modelId: 'HD785-7', payload: 30 },
        { modelId: 'HD785-7', payload: 31 },
      ],
    })
    expect(r.success).toBe(false)
    expect(r.error?.issues.map((i) => i.message)).toContain(MATERIAL_MSG.modelDup)
  })
  it('unitAllowed', () => {
    expect(unitAllowed('waste', 'BCM')).toBe(true)
    expect(unitAllowed('product', 'BCM')).toBe(false)
    expect(unitAllowed('product', 'WMT')).toBe(true)
  })
})

describe('materialPatchSchema', () => {
  it('patch kosong ditolak', () => {
    const r = materialPatchSchema.safeParse({})
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe(MATERIAL_MSG.empty)
  })
  it('patch sebagian lolos', () => {
    expect(materialPatchSchema.safeParse({ isActive: false }).success).toBe(true)
  })
})
