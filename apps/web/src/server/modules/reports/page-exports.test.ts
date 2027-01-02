// Export Excel Safety dan Performance. DB lokal lewat withRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { INITIAL_SCHEDULE, productionDayIn } from '@fms/domain'
import ExcelJS from 'exceljs'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'ready', hget: vi.fn(async () => null) }) }))

const { bindTx } = await import('@/server/test-db-mock')
const { exportPerformance, exportSafety, safetyFilter } = await import('./page-exports')
const service = await import('./reports.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const now = new Date('2020-03-03T03:00:00Z')
const day = productionDayIn(INITIAL_SCHEDULE, DAY)
const p = { preset: 'custom' as const, from: day.start, to: day.end, label: DAY }

const open = <T>(fn: (sql: Db) => Promise<T>): Promise<T> =>
  withRollback(async (sql) => {
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })

/** Isi tiap sheet tanpa 4 baris kepala, plus catatan di baris 3. */
async function read(file: Buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(file as unknown as ArrayBuffer)
  return wb.worksheets.map((ws) => {
    const rows: unknown[][] = []
    ws.eachRow((r, n) => {
      if (n > 4) rows.push((r.values as unknown[]).slice(1))
    })
    return { name: ws.name, note: ws.getCell(3, 1).value, rows }
  })
}

const overspeed = (sql: Db, unit: string, severity: string, status: string, n = 1) => sql`
  INSERT INTO overspeed_event (unit_id, started_at, duration_s, max_speed_kmh, speed_limit_kmh, severity, location_label,
    geom, status, notes)
  SELECT ${unit}, ${day.start}::timestamptz + g * interval '1 second', 10, 50, 40, ${severity}, 'Jalan utama KM 2',
    ST_SetSRID(ST_MakePoint(117, 0), 4326), ${status}, 'dibina langsung'
  FROM generate_series(1, ${n}) g`

describe.skipIf(skip)('export Excel halaman', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('Safety: kejadian ikut filter, catatan ikut, sheet lain utuh', async () => {
    const [all, filtered] = await open(async (sql) => {
      await overspeed(sql, 'DT-101', 'minor', 'new')
      await overspeed(sql, 'DT-102', 'critical', 'coached')
      const run = async (f: object) => read((await exportSafety(p, safetyFilter.parse(f), now)).file)
      return [await run({}), await run({ sev: 'critical', follow: 'coached', q: 'km 2' })]
    })
    expect(all.map((s) => s.name)).toEqual([
      'Kejadian overspeed',
      'Skor operator',
      'Fatigue operator',
      'Masuk area terlarang',
    ])
    expect(all[0]?.rows).toHaveLength(2)
    expect(all[0]?.note).toBeNull()
    expect(filtered[0]?.rows.map((r) => [r[1], r[9]])).toEqual([['DT-102', 'dibina langsung']])
  })

  it('Safety: lebih dari batas export dipotong dan diberi catatan', async () => {
    const [sheet] = await open(async (sql) => {
      await overspeed(sql, 'DT-101', 'minor', 'new', 5001)
      return read((await exportSafety(p, safetyFilter.parse({}), now)).file)
    })
    expect(sheet?.rows).toHaveLength(5000)
    expect(sheet?.note).toContain('batas export')
  })

  it('Performance tanpa kelompok hauling: angka KPI dan per jam sama dengan halaman', async () => {
    const [d, sheets] = await open(async (sql) => {
      const at = new Date('2020-03-02T01:10:00Z')
      await sql`
        INSERT INTO cycle (unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
        VALUES ('DT-101', 'OB', ${DAY}, 'DS', ${at}, ${at}, 100, 'valid')`
      return [
        await service.overview(p),
        await read((await exportPerformance(p, 'all', null, now)).file),
      ] as const
    })
    expect(sheets.map((s) => s.name)).toEqual([
      'KPI',
      'Produksi per jam',
      'Model waktu per kelas',
      'Per unit',
      'Pareto kendala',
      'Tindakan perbaikan',
    ])
    const ob = d.production.find((m) => m.materialCode === 'OB')
    expect(ob?.actual).toBeGreaterThan(0)
    expect(sheets[0]?.rows[0]?.slice(0, 3)).toEqual([`Produksi ${ob?.name}`, 'BCM', ob?.actual])
    expect(sheets[1]?.rows.reduce((a, r) => a + Number(r[1]), 0)).toBe(Math.round(ob?.actual ?? 0))
  })

  it('Performance hauling: 12 bulan per kelompok di tab, tahun yang dipilih, capaian dan selisih', async () => {
    const [internal, all] = await open(async (sql) => {
      await sql`UPDATE unit SET haul_group = 'internal' WHERE id = 'DT-101'`
      await sql`DELETE FROM haul_plan`
      await sql`
        INSERT INTO haul_plan (haul_group, month, production_ton, fuel_l, fuel_ratio, ewh_h, reported_ton)
        VALUES ('internal', '2019-02-01', 1000, 10, 0.07, 10, 900)`
      const run = async (view: 'internal' | 'all', year: string | null) =>
        read((await exportPerformance(p, view, year, now)).file)
      return [await run('internal', '2019'), await run('all', null)]
    })
    const months = (s: typeof internal) => s.find((x) => x.name === 'Plan vs aktual 12 bulan')
    expect(months(internal)?.rows).toHaveLength(12)
    expect(new Set(internal[0]?.rows.map((r) => r[0]))).toEqual(new Set(['Hauling internal']))
    expect(months(internal)?.rows[1]?.slice(2)).toEqual([1000, 900, 0.9, -100])
    expect(months(internal)?.note).toContain('2019')
    expect(months(all)?.rows).toHaveLength(24)
    expect(months(all)?.note).toContain('2020')
  })
})
