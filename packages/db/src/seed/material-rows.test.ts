import type { MaterialProfile } from '@fms/shared/master'
import { masterFiles } from '@fms/shared/master'
import { describe, expect, it } from 'vitest'
import { materialRowsFromProfile, payloadRowsFromModels } from './material-rows'

const profiles = masterFiles.commodityProfiles()

describe('materialRowsFromProfile', () => {
  it('profil coal: OB waste 1, COAL product 2', () => {
    const coal = profiles.coal
    if (!coal) throw new Error('profil coal hilang')
    expect(materialRowsFromProfile(coal)).toMatchObject([
      {
        code: 'OB',
        kind: 'waste',
        sort: 1,
        color: 'chart-1',
        unit: 'BCM',
        densityTPerBcm: 2.25,
        isActive: true,
      },
      { code: 'COAL', kind: 'product', sort: 2, color: 'chart-2', unit: 'TON', densityTPerBcm: null },
    ])
  })

  it('profil nickel: SAP product ketiga', () => {
    const nickel = profiles.nickel
    if (!nickel) throw new Error('profil nickel hilang')
    const sap = materialRowsFromProfile(nickel).find((m) => m.code === 'SAP')
    expect(sap).toMatchObject({ sort: 3, color: 'chart-3', kind: 'product', unit: 'WMT' })
  })

  it('kind di material menang: TOPSOIL ton tetap waste', () => {
    const p: MaterialProfile = {
      label: 'Ton semua',
      materials: [
        { code: 'WASTE', name: 'Waste', unit: 'TON', unit_label: 'ton', kind: 'waste' },
        { code: 'TOPSOIL', name: 'Top soil', unit: 'TON', unit_label: 'ton', kind: 'waste' },
        { code: 'LIM', name: 'Limonit', unit: 'TON', unit_label: 'ton', kind: 'product' },
      ],
      waste_material: 'WASTE',
      product_materials: ['LIM'],
      fuel_ratio_units: {},
      dump_point_labels: {},
    }
    expect(materialRowsFromProfile(p).map((m) => m.kind)).toEqual(['waste', 'waste', 'product'])
  })

  it('waste bersatuan WMT ditolak', () => {
    const bad: MaterialProfile = {
      label: 'Rusak',
      materials: [{ code: 'OB', name: 'Overburden', unit: 'WMT', unit_label: 'WMT' }],
      waste_material: 'OB',
      product_materials: [],
      fuel_ratio_units: {},
      dump_point_labels: {},
    }
    expect(() => materialRowsFromProfile(bad)).toThrow()
  })
})

describe('payloadRowsFromModels', () => {
  it('payload dari equipment-models.json', () => {
    const rows = payloadRowsFromModels(masterFiles.equipmentModels(), ['OB', 'COAL'])
    expect([...rows].sort((a, b) => a.modelId.localeCompare(b.modelId))).toEqual([
      { modelId: 'FMX440-8x4', materialCode: 'COAL', payload: 30 },
      { modelId: 'HD465-7R', materialCode: 'OB', payload: 24 },
      { modelId: 'HD785-7', materialCode: 'OB', payload: 40 },
    ])
  })
})
