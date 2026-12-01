import { describe, expect, it } from 'vitest'
import { EN } from '@/lib/i18n/en'
import {
  MASTER_MSG,
  operatorCreateSchema,
  operatorUpdateSchema,
  quickMessageCreateSchema,
  unitCreateSchema,
} from '@/lib/master-records'
import { operatorConfig, unitConfig } from './master-fields'
import { toBody, validate } from './record-form'

describe('form Master Data', () => {
  it('unit: wajib kosong ditolak per isian, angka koma diterima', () => {
    const fields = unitConfig.fields([
      { id: 'HD785-7', cls: 'dump_truck', brand: 'Komatsu', model: 'HD785-7' },
    ])
    const empty = validate(
      unitCreateSchema,
      toBody(fields, { id: '', modelId: '', hmStart: '' }, true, 'create'),
    )
    expect(empty.input).toBeNull()
    expect(empty.errors).toMatchObject({
      id: MASTER_MSG.unitId,
      modelId: MASTER_MSG.model,
      hmStart: MASTER_MSG.number,
    })
    const ok = validate(
      unitCreateSchema,
      toBody(
        fields,
        { id: 'dt-110', modelId: 'HD785-7', hmStart: '1200,5', year: '', tablet: 'TAB-110' },
        true,
        'create',
      ),
    )
    expect(ok.input).toMatchObject({
      id: 'DT-110',
      hmStart: 1200.5,
      year: null,
      gpsImei: null,
      tablet: 'TAB-110',
    })
  })

  it('kode unit dan ID operator format nikel WBN diterima', () => {
    const unitId = (id: string) => unitCreateSchema.shape.id.safeParse(id)
    for (const id of ['adt 108', 'COMPRESSOR 16', 'LV SANY X97', 'DT-110'])
      expect(unitId(id).success).toBe(true)
    for (const id of ['ADT  108', 'DT_110', 'DT-']) expect(unitId(id).success).toBe(false)
    const opId = (id: string) =>
      operatorCreateSchema.safeParse({ id }).error?.issues.some((i) => i.path[0] === 'id')
    expect(opId('OPR-W0001')).toBe(false)
    expect(opId('OPR-1050')).toBe(false)
    expect(opId('OPR-WX001')).toBe(true)
  })

  it('operator: PIN wajib saat tambah, kosong saat ubah = PIN lama; SIMPER butuh tanggal', () => {
    const base = { id: 'OPR-1050', name: 'Tes', crew: 'A', role: 'operator', pin: '' }
    const create = validate(
      operatorCreateSchema,
      toBody(operatorConfig.fields('create'), base, true, 'create'),
    )
    expect(create.errors.pin).toBe(MASTER_MSG.pin)
    const edit = validate(
      operatorUpdateSchema,
      toBody(operatorConfig.fields('edit'), { ...base, simperNumber: 'S-1' }, true, 'edit'),
    )
    expect(edit.errors).toEqual({ simperExpiry: MASTER_MSG.simperExpiry })
    const fine = validate(operatorUpdateSchema, toBody(operatorConfig.fields('edit'), base, false, 'edit'))
    expect(fine.input).toMatchObject({ pin: null, isActive: false, employeeNo: null })
    expect(fine.input).not.toHaveProperty('id')
  })

  it('pesan cepat: kode dan arah divalidasi', () => {
    const r = quickMessageCreateSchema.safeParse({
      code: 'q-1',
      kind: 'x',
      text: 'Halo',
      sort: 1,
      isActive: true,
    })
    expect(r.success).toBe(false)
    expect(
      quickMessageCreateSchema.parse({
        code: 'q10',
        kind: 'broadcast',
        text: 'Halo',
        sort: 1,
        isActive: true,
      }).code,
    ).toBe('Q10')
  })

  it('pesan validasi ada di kamus', () => {
    expect(Object.values(MASTER_MSG).filter((m) => !(m in EN))).toEqual([])
  })
})
