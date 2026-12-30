// Tes murni susunan baris Excel daftar unit (tanpa DB).
import type { UnitLive } from '@fms/shared'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => ({ db: () => ({}) }))

const { buildExportRows, exportColumns, exportIdsSchema } = await import('./units-export')
type UnitRow = Parameters<typeof buildExportRows>[0]['master'][number]
type Summary = Parameters<typeof buildExportRows>[0]['summary'][number]

const master = [
  { id: 'DT-101', cls: 'dump_truck', brand: 'Komatsu', model: 'HD785', fleetId: 'FL-1' },
  { id: 'EX-01', cls: 'excavator', brand: 'Komatsu', model: 'PC1250', fleetId: 'FL-1' },
] as UnitRow[]
const live = [
  { id: 'DT-101', st: 'standby', rs: 'S06', operatorId: 'OPR-1001', loggedIn: true, rit: 4, hm: 1201.5 },
  { id: 'EX-01', st: 'operating', rs: null, operatorId: 'OPR-2', loggedIn: false, rit: 9, hm: null },
] as UnitLive[]
const summary = [
  { unitId: 'DT-101', volume: 100, materialUnit: 'BCM', fuelUsedL: 50, hmLast: 1200 },
  { unitId: 'EX-01', volume: 300, materialUnit: 'BCM', fuelUsedL: 80, hmLast: 5000 },
] as Summary[]
const full = { production: true, fuel: true }
const base = {
  master,
  live,
  summary,
  operatorName: new Map([['OPR-1001', 'Budi']]),
  reasonName: new Map([['S06', 'Menunggu perintah']]),
}

describe('export daftar unit', () => {
  it('urutan ikut ids, id tak dikenal dilewati', () => {
    const rows = buildExportRows({ ...base, ids: ['EX-01', 'XX-99', 'DT-101'], can: full })
    expect(rows.map((r) => r.unit)).toEqual(['EX-01', 'DT-101'])
  })

  it('isi sel', () => {
    const [dt, ex] = buildExportRows({ ...base, ids: ['DT-101', 'EX-01'], can: full })
    expect(dt).toMatchObject({
      status: 'Standby',
      reason: 'S06 Menunggu perintah',
      operator: 'Budi',
      rit: 4,
      hm: 1201.5,
    })
    expect(ex).toMatchObject({ operator: null, rit: null, hm: 5000 })
  })

  it('tanpa akses', () => {
    const can = { production: false, fuel: false }
    const [row] = buildExportRows({ ...base, ids: ['DT-101'], can })
    for (const k of ['volume', 'materialUnit', 'fuelUsedL']) expect(row).not.toHaveProperty(k)
    const keys = exportColumns(can).map((c) => c.key)
    expect(keys).toEqual(['unit', 'model', 'status', 'reason', 'operator', 'fleet', 'rit', 'hm'])
    expect(exportColumns(full).map((c) => c.key)).toContain('fuelUsedL')
  })

  it('controller menolak ids rusak', () => {
    expect(exportIdsSchema.safeParse('DT-101,EX-01').success).toBe(true)
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `DT-${100 + i}`).join(',')
    // MBMA punya 193 unit: export tanpa filter mengirim semuanya
    expect(exportIdsSchema.safeParse(ids(193)).success).toBe(true)
    for (const bad of ['', 'dt-1', ids(501)]) expect(exportIdsSchema.safeParse(bad).success).toBe(false)
  })
})
