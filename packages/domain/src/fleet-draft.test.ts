import { describe, expect, it } from 'vitest'
import {
  type FleetDraft,
  type FleetDraftContext,
  fleetOverLimit,
  truckFit,
  validateFleetDraft,
} from './fleet-draft'

const PASSES_EX05: Record<string, number> = { 'FMX440-8x4': 8, 'HD465-7R': 6 }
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
    maxTrucks: 60,
    moves: [],
    fleets: [fleet(1), fleet(2), fleet(3), fleet(4), fleet(5, false)],
    fronts: [1, 2, 3, 4, 5].map((n) => ({ id: `GF-LZ-0${n}`, nodeId: `LP0${n}`, isActive: true })),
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
  loadGeofenceId: 'GF-LZ-05',
  materialCode: 'COAL',
  dumpGeofenceId: 'GF-DZ-ROM',
  truckIds: ['DT-305', 'DT-306'],
  isActive: true,
  ...over,
})

const codes = (d: FleetDraft, c = ctx()) => validateFleetDraft(d, c).map((i) => i.code)

describe('validateFleetDraft', () => {
  it('draft GF-LZ-05 / COAL / ROM / DT-305 + DT-306 lolos', () => {
    expect(validateFleetDraft(draft(), ctx())).toEqual([])
  })

  it('front dipakai fleet aktif lain', () => {
    const issues = validateFleetDraft(
      draft({ loadGeofenceId: 'GF-LZ-02', materialCode: 'OB', dumpGeofenceId: 'GF-DZ-B1', truckIds: [] }),
      ctx(),
    )
    expect(issues).toEqual([{ field: 'front', code: 'front_in_use', ref: 'Fleet EX-02' }])
    expect(
      validateFleetDraft(
        draft({
          name: 'Fleet EX-02',
          loadGeofenceId: 'GF-LZ-02',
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
    expect(codes(draft(), c)).toContain('front_in_use')
    // fleet nonaktif boleh memakai front yang sedang dipakai
    expect(codes(draft({ isActive: false, truckIds: [] }), c)).toEqual([])
  })

  it('front nonaktif, tidak ada, atau tanpa simpul', () => {
    const c = ctx()
    const f5 = c.fronts.find((f) => f.id === 'GF-LZ-05')
    if (f5) f5.isActive = false
    expect(codes(draft(), c)).toContain('front_inactive')
    expect(codes(draft({ loadGeofenceId: 'GF-LZ-99' }))).toContain('front_required')
    const c2 = ctx()
    const g = c2.fronts.find((f) => f.id === 'GF-LZ-05')
    if (g) g.nodeId = null
    expect(codes(draft(), c2)).toContain('load_area_no_node')
  })

  it('titik buang tanpa simpul, material beda, atau sama dengan titik muat', () => {
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-X' }))).toContain('dump_no_node')
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-B1' }))).toContain('dump_material_mismatch')
    expect(codes(draft({ dumpGeofenceId: 'GF-DZ-LP5' }))).toContain('dump_same_as_load')
    expect(codes(draft({ dumpGeofenceId: null }))).toContain('dump_required')
  })

  it('truk tanpa payload material ditolak, model apa pun boleh (tanpa excavator)', () => {
    const b = validateFleetDraft(draft({ truckIds: ['DT-201'] }), ctx())
    expect(b).toContainEqual({ field: 'trucks', code: 'truck_no_payload', unitIds: ['DT-201'] })
    expect(
      codes(draft({ materialCode: 'OB', dumpGeofenceId: 'GF-DZ-T1', truckIds: ['DT-101', 'DT-201'] })),
    ).toEqual([])
    expect(codes(draft({ truckIds: ['DT-999'] }))).toContain('truck_model_incompatible')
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
          loadGeofenceId: 'GF-LZ-02',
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

  it('wajib isi front dan material; material nonaktif ditolak', () => {
    expect(codes(draft({ loadGeofenceId: null }))).toContain('front_required')
    expect(codes(draft({ materialCode: null }))).toContain('material_required')
    const c = ctx({ materials: [{ code: 'COAL', isActive: false }] })
    expect(codes(draft(), c)).toContain('material_inactive')
  })
})

describe('truckFit', () => {
  it('cek model (kalau ada alat muat) lalu payload', () => {
    expect(truckFit({ modelId: 'FMX440-8x4', payloads: { COAL: 30 } }, PASSES_EX05, 'COAL')).toBe('ok')
    expect(truckFit({ modelId: 'HD785-7', payloads: { OB: 40 } }, PASSES_EX05, 'COAL')).toBe(
      'model_incompatible',
    )
    expect(truckFit({ modelId: 'HD465-7R', payloads: { OB: 24 } }, PASSES_EX05, 'COAL')).toBe('no_payload')
    expect(truckFit({ modelId: 'HD785-7', payloads: { COAL: 40 } }, null, 'COAL')).toBe('ok')
    expect(truckFit({ modelId: 'HD785-7', payloads: { OB: 40 } }, null, 'COAL')).toBe('no_payload')
  })

  it('batas hauler: pas batas lolos, lebih satu ditolak dengan angkanya', () => {
    expect(codes(draft(), ctx({ maxTrucks: 2 }))).toEqual([])
    expect(validateFleetDraft(draft(), ctx({ maxTrucks: 1 }))).toEqual([
      { field: 'trucks', code: 'too_many_trucks', ref: '1', unitIds: [] },
    ])
  })

  it('batas diturunkan di bawah isi fleet: isian lain tetap bisa disimpan, tambah truk ditolak', () => {
    const f2 = (truckIds: string[]) =>
      draft({ loadGeofenceId: 'GF-LZ-02', materialCode: 'OB', dumpGeofenceId: 'GF-DZ-T1', truckIds })
    const c = ctx({ editingId: 'F2', maxTrucks: 1 })
    expect(codes(f2(['DT-201', 'DT-204']), c)).toEqual([])
    expect(codes(f2(['DT-201', 'DT-204', 'DT-101']), c)).toEqual(['too_many_trucks'])
  })
})

describe('fleetOverLimit', () => {
  const over = (p: Partial<Parameters<typeof fleetOverLimit>[0]>) =>
    fleetOverLimit({ fleetId: 'F1', inFleet: ['A', 'B'], asked: ['A', 'B', 'C'], moves: [], max: 3, ...p })

  it('truk yang sedang menuju fleet ikut dihitung dan disebut', () => {
    expect(over({})).toBeNull()
    expect(over({ moves: [{ unitId: 'D', fleetId: 'F1' }] })).toEqual(['D'])
    expect(over({ moves: [{ unitId: 'D', fleetId: 'F2' }] })).toBeNull()
  })

  it('truk di fleet yang juga punya perintah ke fleet itu, atau yang diminta lagi, dihitung sekali', () => {
    const moves = [
      { unitId: 'A', fleetId: 'F1' },
      { unitId: 'C', fleetId: 'F1' },
    ]
    expect(over({ moves })).toBeNull()
    expect(over({ moves, max: 2 })).toBeNull()
    expect(over({ moves, asked: ['A', 'B', 'C', 'E'], max: 3 })).toEqual([])
  })

  it('truk yang sedang keluar dihitung di fleet tujuannya saja', () => {
    expect(over({ max: 2 })).toEqual([])
    expect(over({ max: 2, moves: [{ unitId: 'A', fleetId: 'F2' }] })).toBeNull()
    expect(over({ max: 2, moves: [{ unitId: 'A', fleetId: null }] })).toBeNull()
  })

  it('truk yang dikeluarkan dari isian tidak dihitung walau punya perintah penyegaran ke fleet itu', () => {
    expect(over({ asked: ['B', 'C'], max: 2, moves: [{ unitId: 'A', fleetId: 'F1' }] })).toBeNull()
  })

  it('fleet baru: truk yang sedang dilepas dari fleet lain tetap dihitung', () => {
    const moves = [{ unitId: 'A', fleetId: null }]
    expect(over({ fleetId: null, inFleet: [], asked: ['A', 'B'], max: 1, moves })).toEqual([])
  })
})
