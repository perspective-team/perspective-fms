// Export Excel detail unit dan Master Data. DB lokal lewat withRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import ExcelJS from 'exceljs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { UNIT_TABS, type UnitTab } from '@/lib/units'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'ready', hget: vi.fn(async () => null) }) }))

const { bindTx } = await import('@/server/test-db-mock')
const { exportUnit } = await import('./unit-export')
const { exportMaster } = await import('../master/master-export')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const from = new Date('2020-03-01T00:00:00Z')
const range = { key: 'custom' as const, from, to: new Date('2020-03-02T00:00:00Z'), label: 'x' }
const now = new Date('2020-03-02T03:00:00Z')

const open = <T>(fn: (sql: Db) => Promise<T>): Promise<T> =>
  withRollback(async (sql) => {
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })

async function read(file: Buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(file as unknown as ArrayBuffer)
  return new Map(
    wb.worksheets.map((ws) => {
      const rows: unknown[][] = []
      ws.eachRow((r, n) => {
        if (n >= 4) rows.push((r.values as unknown[]).slice(1))
      })
      return [ws.name, rows]
    }),
  )
}

async function seed(sql: Db) {
  const at = (h: number) => new Date(from.getTime() + h * 3_600_000)
  for (const [status, a, b] of [
    ['operating', 1, 5],
    ['standby', 5, 7],
    ['breakdown', 7, 8],
  ] as const)
    await sql`
      INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
      VALUES ('DT-101', ${status}, ${at(a)}, ${at(b)}, '2020-03-01', 'DS')`
  await sql`
    INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l, engine_s, idle_fuel_l)
    VALUES ('DT-101', ${at(1)}, 40, 3600, 5)`
  // lebih dari batas layar (500)
  await sql`
    INSERT INTO overspeed_event (unit_id, started_at, duration_s, max_speed_kmh, speed_limit_kmh, severity, geom, status)
    SELECT 'DT-101', ${at(1)}::timestamptz + g * interval '1 second', 10, 50, 40, 'minor',
      ST_SetSRID(ST_MakePoint(117, 0), 4326), 'new'
    FROM generate_series(1, 501) g`
}

describe.skipIf(skip)('export detail unit dan Master Data', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  const run = (tabs: readonly UnitTab[]) =>
    open(async (sql) => {
      await seed(sql)
      return read((await exportUnit('DT-101', range, tabs, now)).file)
    })

  it('semua tab: ringkasan, daftar tiap tab, tidak berhenti di batas layar', async () => {
    const s = await run(UNIT_TABS)
    expect([...s.keys()]).toEqual([
      'Ringkasan',
      'Pemakaian fuel per jam',
      'Isi fuel',
      'Kejadian overspeed',
      'Kejadian kelelahan',
      'Sesi login',
      'Breakdown',
      'Jam per status',
      'Ritase per hari',
      'Kejadian non-operasi',
      'Operator',
    ])
    const value = (group: string, item: string) =>
      s.get('Ringkasan')?.find((r) => r[0] === group && r[1] === item)?.[2]
    expect(value('Performance', 'Operasi')).toBe(4)
    expect(value('Fuel', 'Total liter')).toBe(40)
    expect(value('Keselamatan', 'Overspeed')).toBe(501)
    expect(s.get('Kejadian overspeed')).toHaveLength(502)
    expect(s.get('Kejadian non-operasi')?.slice(1)).toHaveLength(2)
  })

  it('tab tanpa hak akses tidak ikut di file', async () => {
    const s = await run(['fuel'])
    expect([...s.keys()]).toEqual(['Ringkasan', 'Pemakaian fuel per jam', 'Isi fuel'])
    expect(
      new Set(
        s
          .get('Ringkasan')
          ?.slice(1)
          .map((r) => r[0]),
      ),
    ).toEqual(new Set(['Fuel']))
  })

  it('unit tidak dikenal ditolak', async () => {
    await expect(open(() => exportUnit('DT-999', range, ['riwayat'], now))).rejects.toMatchObject({
      status: 404,
    })
  })

  it('Master Data: semua tab dan semua baris, tanpa PIN dan profil simulator', async () => {
    const [s, n] = await open(async (sql) => {
      const [c] = await sql<{ units: number; operators: number }[]>`
        SELECT (SELECT count(*)::int FROM unit) AS units, (SELECT count(*)::int FROM operator) AS operators`
      return [await read((await exportMaster()).file), c] as const
    })
    expect([...s.keys()]).toEqual([
      'Unit',
      'Operator',
      'Material',
      'Geofence',
      'Jaringan jalan',
      'Kode delay',
      'Pesan cepat',
    ])
    expect(s.get('Unit')).toHaveLength((n?.units ?? 0) + 1)
    expect(s.get('Operator')).toHaveLength((n?.operators ?? 0) + 1)
    const text = JSON.stringify([...s])
    expect(text).not.toMatch(/\$2[aby]\$/)
    expect(text).not.toMatch(/sim_?profile|pin_?hash/i)
  })
})
