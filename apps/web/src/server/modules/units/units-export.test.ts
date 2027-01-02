// Tes murni susunan baris Excel daftar unit (tanpa DB).
import type { UnitLive } from '@fms/shared'
import ExcelJS from 'exceljs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => ({ db: () => ({}) }))
const db: { units: { id: string }[]; live: unknown[] } = { units: [], live: [] }
vi.mock('./units.repository', async (load) => ({
  ...(await load<object>()),
  listUnits: async () => db.units,
}))
vi.mock('./live.service', () => ({ initialSnapshot: async () => ({ units: db.live }) }))
vi.mock('./units.service', () => ({ unitsShiftSummary: async () => [] }))
vi.mock('../master/master.repository', () => ({ delayCodes: async () => [], operators: async () => [] }))

const { buildExportRows, exportColumns, exportUnits, unitExportQuery } = await import('./units-export')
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

  it('193 unit (MBMA) ikut semua, saringan dan urutan sama dengan layar', async () => {
    db.units = Array.from({ length: 193 }, (_, i) => ({ ...master[0], id: `DT-${100 + i}` }) as UnitRow)
    db.live = db.units.map(
      (u, i) => ({ ...live[0], id: u.id, st: i < 3 ? 'delay' : 'operating', hm: i }) as UnitLive,
    )
    const ids = async (query: Record<string, string>) => {
      const now = new Date('2026-11-12T04:00:00Z')
      const { file } = await exportUnits(unitExportQuery.parse(query), now, full)
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(file as unknown as ArrayBuffer)
      return (wb.worksheets[0]?.getColumn(1).values ?? []).slice(5)
    }
    expect(await ids({})).toHaveLength(193)
    expect(await ids({ box: 'delay', sort: 'hm', dir: 'desc' })).toEqual(['DT-102', 'DT-101', 'DT-100'])
    expect(await ids({ q: 'dt-29' })).toEqual(['DT-290', 'DT-291', 'DT-292'])
  })

  it('saringan rusak ditolak', () => {
    for (const bad of [{ box: 'x' }, { sort: 'pin' }, { dir: 'up' }, { cls: '' }])
      expect(unitExportQuery.safeParse(bad).success).toBe(false)
  })
})
