import { describe, expect, it } from 'vitest'
import { type FleetDraft, type FleetDraftContext, truckFit, validateFleetDraft } from './fleet-draft'

const PASSES: Record<string, Record<string, number>> = {
  'EX-01': { 'HD785-7': 5 },
  'EX-02': { 'HD465-7R': 5, 'HD785-7': 8 },
  'EX-03': { 'FMX440-8x4': 8, 'HD465-7R': 6 },
  'EX-04': { 'HD465-7R': 5, 'HD785-7': 8 },
  'EX-05': { 'FMX440-8x4': 8, 'HD465-7R': 6 },
}
const PAYLOADS: Record<string, Record<string, number>> = {
  'HD785-7': { OB: 40 },
  'HD465-7R': { OB: 24 },
  'FMX440-8x4': { COAL: 30 },
}

function ctx(over: Partial<FleetDraftContext> = {}): FleetDraftContext {
  const fleet = (n: number, isActive = true) => ({
    id: `F${n}`,
    name: `Fleet EX-0${n}`,
    isActive,
    loaderUnitId: `EX-0${n}`,
    loadGeofenceId: `GF-LZ-0${n}`,
  })
  const truck = (unitId: string, modelId: string, fleetId: string | null) => ({
    unitId,
    modelId,
    fleetId,
    status: 'operating' as const,
    payloads: PAYLOADS[modelId] ?? {},
  })
  return {
    editingId: null,
    fleets: [fleet(1), fleet(2), fleet(3), fleet(4), fleet(5, false)],
    loaders: [1, 2, 3, 4, 5].map((n) => ({
      unitId: `EX-0${n}`,
      passes: PASSES[`EX-0${n}`] ?? {},
      loadArea: { id: `GF-LZ-0${n}`, nodeId: `LP0${n}`, isActive: true },
    })),
    dumps: [
      { id: 'GF-DZ-T1', nodeId: 'DP_T1', materialCode: 'OB', isActive: true },
      { id: 'GF-DZ-T2', nodeId: 'DP_T2', materialCode: 'OB', isActive: true },
      { id: 'GF-DZ-B1', nodeId: 'DP_B1', materialCode: 'OB', isActive: true },
      { id: 'GF-DZ-ROM', nodeId: 'ROM', materialCode: 'COAL', isActive: true },
      { id: 'GF-DZ-X', nodeId: null, materialCode: null, isActive: true },
      { id: 'GF-DZ-LP5', nodeId: 'LP05', materialCode: null, isActive: true },
    ],
    materials: [
      { code: 'OB', isActive: true },
      { code: 'COAL', isActive: true },
    ],
    trucks: [
      truck('DT-101', 'HD785-7', 'F1'),
      truck('DT-201', 'HD465-7R', 'F2'),
      truck('DT-204', 'HD465-7R', 'F2'),
      truck('DT-305', 'FMX440-8x4', null),
      truck('DT-306', 'FMX440-8x4', null),
    ],
    ...over,
  }
}

const draft = (over: Partial<FleetDraft> = {}): FleetDraft => ({
  name: 'Fleet Baru',
  loaderUnitId: 'EX-05',
  materialCode: 'COAL',
  dumpGeofenceId: 'GF-DZ-ROM',
  truckIds: ['DT-305', 'DT-306'],
  isActive: true,
  ...over,
})

const codes = (d: FleetDraft, c = ctx()) => validateFleetDraft(d, c).map((i) => i.code)

describe('validateFleetDraft', () => {
  it('draft EX-05 / COAL / ROM / DT-305 + DT-306 lolos', () => {
    expect(validateFleetDraft(draft(), ctx())).toEqual([])
  })

  it('alat muat dipakai fleet aktif lain', () => {
    const issues = validateFleetDraft(
      draft({ loaderUnitId: 'EX-02', materialCode: 'OB', dumpGeofenceId: 'GF-DZ-B1', truckIds: [] }),
      ctx(),
    )
    expect(issues).toEqual([{ field: 'loader', code: 'loader_in_use', ref: 'Fleet EX-02' }])
    expect(
      validateFleetDraft(
        draft({
          name: 'Fleet EX-02',
          loaderUnitId: 'EX-02',
          materialCode: 'OB',
          dumpGeofenceId: 'GF-DZ-B1',
          truckIds: [],
        }),
        ctx({ editingId: 'F2' }),
      ),
    ).toEqual([])
    const c = ctx()
    const f5 = c.fleets.find((f) => f.id === 'F5')
    if (f5) f5.isActive = true
    expect(codes(draft(), c)).toContain('loader_in_use')
  })

  it('area muat yang sama juga dihitung dipakai', () => {
    const c = ctx()
    const ex05 = c.loaders.find((l) => l.unitId === 'EX-05')
    if (ex05) ex05.loadArea = { id: 'GF-LZ-01', nodeId: 'LP01', isActive: true }
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-ROM' }), c)).toContain('loader_in_use')
  })

  it('alat muat tanpa area muat atau area tanpa simpul', () => {
    const c = ctx()
    const ex05 = c.loaders.find((l) => l.unitId === 'EX-05')
    if (ex05) ex05.loadArea = null
    expect(codes(draft(), c)).toContain('loader_no_load_area')
    const c2 = ctx()
    const ex = c2.loaders.find((l) => l.unitId === 'EX-05')
    if (ex) ex.loadArea = { id: 'GF-LZ-05', nodeId: null, isActive: true }
    expect(codes(draft(), c2)).toContain('load_area_no_node')
  })

  it('titik buang tanpa simpul, material beda, atau sama dengan titik muat', () => {
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-X' }))).toContain('dump_no_node')
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-B1' }))).toContain('dump_material_mismatch')
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-LP5' }))).toContain('dump_same_as_load')
    expect(codes(draft({ dumpGeofenceId: null }))).toContain('dump_required')
  })

  it('truk tidak cocok model atau tanpa payload', () => {
    const a = validateFleetDraft(draft({ truckIds: ['DT-101'] }), ctx())
    expect(a).toContainEqual({ field: 'trucks', code: 'truck_model_incompatible', unitIds: ['DT-101'] })
    const b = validateFleetDraft(draft({ truckIds: ['DT-201'] }), ctx())
    expect(b).toContainEqual({ field: 'trucks', code: 'truck_no_payload', unitIds: ['DT-201'] })
  })

  it('truk breakdown belum di fleet tidak bisa dipilih, yang sudah di fleet boleh', () => {
    const c = ctx()
    const t = c.trucks.find((x) => x.unitId === 'DT-306')
    if (t) t.status = 'breakdown'
    expect(validateFleetDraft(draft(), c)).toContainEqual({
      field: 'trucks',
      code: 'truck_unavailable',
      unitIds: ['DT-306'],
    })
    const c2 = ctx({ editingId: 'F2' })
    const t2 = c2.trucks.find((x) => x.unitId === 'DT-204')
    if (t2) t2.status = 'breakdown'
    expect(
      validateFleetDraft(
        draft({
          name: 'Fleet EX-02',
          loaderUnitId: 'EX-02',
          materialCode: 'OB',
          dumpGeofenceId: 'GF-DZ-B1',
          truckIds: ['DT-201', 'DT-204'],
        }),
        c2,
      ),
    ).toEqual([])
  })

  it('nama dan status aktif', () => {
    expect(validateFleetDraft(draft({ name: ' fleet ex-01 ' }), ctx())).toContainEqual({
      field: 'name',
      code: 'name_taken',
      ref: 'Fleet EX-01',
    })
    expect(codes(draft({ name: 'ab' }))).toContain('name_required')
    expect(codes(draft({ isActive: false }))).toContain('trucks_need_active')
    expect(codes(draft({ isActive: false, truckIds: [] }))).toEqual([])
  })

  it('wajib isi alat muat dan material; material nonaktif ditolak', () => {
    expect(codes(draft({ loaderUnitId: null }))).toContain('loader_required')
    expect(codes(draft({ materialCode: null }))).toContain('material_required')
    const c = ctx({ materials: [{ code: 'COAL', isActive: false }] })
    expect(codes(draft(), c)).toContain('material_inactive')
  })
})

describe('truckFit', () => {
  it('cek model lalu payload', () => {
    expect(truckFit({ modelId: 'FMX440-8x4', payloads: { COAL: 30 } }, PASSES['EX-05'] ?? {}, 'COAL')).toBe(
      'ok',
    )
    expect(truckFit({ modelId: 'HD785-7', payloads: { OB: 40 } }, PASSES['EX-05'] ?? {}, 'COAL')).toBe(
      'model_incompatible',
    )
    expect(truckFit({ modelId: 'HD465-7R', payloads: { OB: 24 } }, PASSES['EX-05'] ?? {}, 'COAL')).toBe(
      'no_payload',
    )
  })
})
