import { MATERIAL_MSG, type MaterialDto } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { emptyForm, formFrom, parseDecimalInput, validateMaterialForm } from './material-form'

const ctx = {
  mode: 'create' as const,
  existingCodes: ['OB', 'COAL'],
  truckModelIds: ['HD785-7', 'HD465-7', 'FMX460'],
}

const base = () => ({
  ...emptyForm(3),
  code: 'lim',
  name: 'Batu gamping',
  kind: 'product' as const,
  unit: 'TON' as const,
})

describe('parseDecimalInput', () => {
  it('koma atau titik desimal', () => {
    expect(parseDecimalInput('35,5')).toBe(35.5)
    expect(parseDecimalInput('35.5')).toBe(35.5)
    expect(parseDecimalInput(' 40 ')).toBe(40)
  })
  it('kosong = undefined', () => {
    expect(parseDecimalInput('')).toBeUndefined()
    expect(parseDecimalInput('   ')).toBeUndefined()
  })
  it('salah = null', () => {
    expect(parseDecimalInput('35,555')).toBeNull()
    expect(parseDecimalInput('1.234,5')).toBeNull()
    expect(parseDecimalInput('abc')).toBeNull()
    expect(parseDecimalInput('-3')).toBeNull()
  })
})

describe('validateMaterialForm create', () => {
  it('kode huruf kecil jadi besar', () => {
    const r = validateMaterialForm(base(), ctx)
    expect(r.errors).toEqual({})
    expect(r.input && 'code' in r.input ? r.input.code : null).toBe('LIM')
  })
  it('kode sudah dipakai', () => {
    const r = validateMaterialForm({ ...base(), code: 'ob' }, ctx)
    expect(r.errors.code).toBe('Kode ini sudah dipakai material lain.')
    expect(r.input).toBeNull()
  })
  it('kode salah format', () => {
    expect(validateMaterialForm({ ...base(), code: '1A' }, ctx).errors.code).toBe(MATERIAL_MSG.code)
  })
  it('waste + WMT ditolak', () => {
    const r = validateMaterialForm({ ...base(), kind: 'waste', unit: 'WMT' }, ctx)
    expect(r.errors.unit).toBe(MATERIAL_MSG.unitKind)
  })
  it('payload', () => {
    const zero = validateMaterialForm({ ...base(), payloads: { 'HD785-7': '0' } }, ctx)
    expect(zero.errors['payload.HD785-7']).toBe(MATERIAL_MSG.payload)
    const bad = validateMaterialForm({ ...base(), payloads: { 'HD785-7': '35,555' } }, ctx)
    expect(bad.errors['payload.HD785-7']).toBe(MATERIAL_MSG.payload)
    const ok = validateMaterialForm({ ...base(), payloads: { 'HD785-7': '35,5', 'HD465-7': '' } }, ctx)
    expect(ok.errors).toEqual({})
    expect(ok.input?.payloads).toEqual([{ modelId: 'HD785-7', payload: 35.5 }])
  })
  it('densitas koma', () => {
    const r = validateMaterialForm({ ...base(), density: '2,25' }, ctx)
    expect(r.input?.densityTPerBcm).toBe(2.25)
    expect(validateMaterialForm({ ...base(), density: 'x' }, ctx).errors.density).toBe(MATERIAL_MSG.density)
    expect(validateMaterialForm({ ...base(), density: '' }, ctx).input?.densityTPerBcm).toBeNull()
  })
  it('nama kosong', () => {
    expect(validateMaterialForm({ ...base(), name: ' ' }, ctx).errors.name).toBe(MATERIAL_MSG.name)
  })
  it('form kosong: kode dan nama sama-sama ditandai', () => {
    const r = validateMaterialForm(emptyForm(3), ctx)
    expect(Object.keys(r.errors).sort()).toEqual(['code', 'name'])
  })
  it('urutan salah', () => {
    expect(validateMaterialForm({ ...base(), sort: '1,5' }, ctx).errors.sort).toBeDefined()
  })
})

describe('validateMaterialForm edit', () => {
  const ob: MaterialDto = {
    code: 'OB',
    name: 'Overburden',
    kind: 'waste',
    unit: 'BCM',
    densityTPerBcm: null,
    color: 'chart-1',
    sort: 1,
    isActive: true,
    updatedAt: null,
    updatedBy: null,
    payloads: [{ modelId: 'HD785-7', payload: 40 }],
    usage: { fleets: 2, activeFleetIds: ['F1'], geofences: 1, cycles: 10, cycles30d: 10, targets: 1 },
  }
  it('tanpa code, kode sendiri tidak dianggap bentrok', () => {
    const f = formFrom(ob)
    expect(f.payloads['HD785-7']).toBe('40')
    const r = validateMaterialForm(f, { ...ctx, mode: 'edit' })
    expect(r.errors).toEqual({})
    expect(r.input).not.toBeNull()
    expect(r.input && 'code' in r.input).toBe(false)
    expect(r.input?.payloads).toEqual([{ modelId: 'HD785-7', payload: 40 }])
  })
})
