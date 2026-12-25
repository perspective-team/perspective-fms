// Plan hauling bulanan: pratinjau, simpan, baca, export, dan hak akses. DB lokal lewat withRollback. Angka karangan.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { accessMapFromSeed, type HaulType } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import ExcelJS from 'exceljs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
// 1 Maret 2020 03.00 WITA: hari produksi masih 29 Februari
const redisMock = { status: 'ready', hget: vi.fn(async () => '2020-02-29T19:00:00.000Z') }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))
let role = 'admin'
vi.mock('../../auth/session', () => ({
  requireUser: async () => ({ userId: 'uji', name: 'Uji', role, baseRole: role }),
}))
const seedAccess = accessMapFromSeed(masterFiles.users().role_access)
vi.mock('../../auth/access', () => ({ getRoleAccess: async () => seedAccess }))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./haul-plan.service')
const { saveHaulPlanSchema } = await import('./haul-plan.schema')
const controller = await import('./haul-plan.controller')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

type Cell = string | number | null
async function xlsx(rows: Cell[][], head: string[] = ['Month', 'Plan Prod', 'Actual Prod']) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Query result')
  for (const r of [head, ...rows]) ws.addRow(r)
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

const open = <T>(fn: (sql: Db) => Promise<T>): Promise<T> =>
  withRollback(async (sql) => {
    bindTx(sql)
    try {
      await sql`DELETE FROM haul_plan`
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })

const item = (month: string, planTon: number, reportedTon: number | null = null) => ({
  month,
  planTon,
  reportedTon,
})
const save = (haulType: HaulType, ...items: ReturnType<typeof item>[]) =>
  service.save({ haulType, items }, 'uji')

beforeEach(() => {
  role = 'admin'
})

describe.skipIf(skip)('plan hauling bulanan', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('simpan lalu baca: 12 bulan, bulan tanpa plan null, internal dan external terpisah', () =>
    open(async () => {
      expect(await save('internal', item('2020-01', 1000.5, 900), item('2020-02', 2000))).toEqual({
        created: 2,
        updated: 0,
        same: 0,
      })
      const d = await service.planYear('internal')
      expect([d.year, d.years, d.months.length]).toEqual([2020, [2020], 12])
      expect(d.months.slice(0, 3)).toEqual([
        item('2020-01', 1000.5, 900),
        item('2020-02', 2000),
        { month: '2020-03', planTon: null, reportedTon: null },
      ])
      expect((await service.planYear('external')).months.every((m) => m.planTon === null)).toBe(true)
      await save('internal', item('2019-12', 5))
      expect((await service.planYear('internal', 2019)).years).toEqual([2020, 2019])
    }))

  it('pratinjau: baru, berubah dengan nilai lama, sama, dilewati, dan tidak menulis', () =>
    open(async (sql) => {
      await save('internal', item('2020-01', 1000, 900), item('2020-02', 2000, 1500))
      const p = await service.preview(
        'internal',
        await xlsx([
          ['Jan-20', 1000, 900],
          ['Feb-20', 2500, 1500],
          ['Mar-20', 3000, null],
          ['Apr-20', null, null],
        ]),
      )
      expect(p.rows.map((r) => [r.n, r.month, r.status, r.old?.planTon ?? null])).toEqual([
        [2, '2020-01', 'same', 1000],
        [3, '2020-02', 'changed', 2000],
        [4, '2020-03', 'new', null],
        [5, '2020-04', 'skip', null],
      ])
      expect(p.summary).toEqual({ new: 1, changed: 1, same: 1, skip: 1, error: 0 })
      expect(p.warnings).toEqual([])
      expect((await sql`SELECT 1 FROM haul_plan`).length).toBe(2)
    }))

  it('bulan produksi berjalan tidak ada di file: diperingatkan', () =>
    open(async () => {
      const p = await service.preview('internal', await xlsx([['Mar-20', 10, null]]))
      expect(p.warnings.join()).toMatch(/Feb 2020/)
    }))

  it('import ulang: cuma bulan yang dikirim berubah, aktual kosong tidak menghapus, nilai lama di audit_log', () =>
    open(async (sql) => {
      await save('internal', item('2020-01', 1000, 900), item('2020-02', 2000, 1500), item('2020-03', 3000))
      const p = await service.preview('internal', await xlsx([['Jan-20', 1000]], ['Month', 'Plan Prod']))
      expect(p.rows[0]?.status).toBe('same')
      expect(await save('internal', item('2020-01', 1000), item('2020-02', 2100))).toEqual({
        created: 0,
        updated: 1,
        same: 1,
      })
      expect((await service.planYear('internal')).months.slice(0, 3)).toEqual([
        item('2020-01', 1000, 900),
        item('2020-02', 2100, 1500),
        item('2020-03', 3000),
      ])
      const logs = await sql<{ entityId: string; data: unknown }[]>`
        SELECT entity_id, data FROM audit_log WHERE action = 'haul_plan_import' AND actor = 'uji' ORDER BY id DESC`
      expect(logs).toHaveLength(2)
      expect(logs[0]).toEqual({
        entityId: 'internal',
        data: {
          source: 'excel',
          months: [{ ...item('2020-02', 2100, 1500), old: { planTon: 2000, reportedTon: 1500 } }],
        },
      })
      // tidak ada yang berubah: tidak menulis log
      await save('internal', item('2020-02', 2100))
      expect(
        (await sql`SELECT 1 FROM audit_log WHERE action = 'haul_plan_import' AND actor = 'uji'`).length,
      ).toBe(2)
    }))

  it('satu baris ditolak database: tidak ada yang tersimpan', () =>
    open(async (sql) => {
      await expect(save('internal', item('2020-01', 10), item('2020-02', -1))).rejects.toThrow()
      expect((await sql`SELECT 1 FROM haul_plan`).length).toBe(0)
    }))

  it('file rusak 400, isi kiriman simpan divalidasi', async () => {
    await expect(
      service.preview('internal', new TextEncoder().encode('x').buffer as ArrayBuffer),
    ).rejects.toMatchObject({ status: 400, code: 'HAUL_PLAN_FILE' })
    const bad = (items: unknown[]) => saveHaulPlanSchema.safeParse({ haulType: 'internal', items }).success
    expect(bad([item('2020-01', 1.005)])).toBe(true)
    expect(bad([])).toBe(false)
    expect(bad([item('2020-13', 1)])).toBe(false)
    expect(bad([item('2020-01', 0)])).toBe(false)
    expect(bad([item('2020-01', 1, 0)])).toBe(false)
    expect(bad([item('2020-01', 1), item('2020-01', 2)])).toBe(false)
  })

  it('export: capaian dan selisih, bulan tanpa aktual kosong', () =>
    open(async () => {
      await save('external', item('2020-01', 1000, 900), item('2020-02', 1000))
      const r = await service.exportSheet('external')
      expect(r.sheets[0]?.rows.slice(0, 2)).toEqual([
        { month: 'Jan 2020', plan: 1000, reported: 900, pct: 0.9, diff: -100 },
        { month: 'Feb 2020', plan: 1000, reported: null, pct: null, diff: null },
      ])
      const res = await controller.exportController(
        new Request('http://x/api/haul-plan/export?type=external&format=csv'),
      )
      expect(await res.text()).toContain('Jan 2020,1000,900,0.9,-100')
      expect(res.headers.get('Content-Disposition')).toContain('plan-bulanan-external-2020.csv')
    }))

  describe('hak akses', () => {
    const get = () => controller.yearController(new Request('http://x/api/haul-plan?type=internal'))
    const post = () =>
      controller.saveController(
        new Request('http://x/api/haul-plan', {
          method: 'POST',
          body: JSON.stringify({ haulType: 'internal', items: [item('2020-01', 1)] }),
        }),
      )

    it('admin: baca dan simpan', () =>
      open(async () => {
        expect((await (await get()).json()).data.canImport).toBe(true)
        expect((await post()).status).toBe(200)
      }))

    // owner di POST ditolak requireUser() (site-guard.test.ts); di sini cuma tombolnya
    it.each(['manager', 'owner'])('%s tanpa Pengaturan: baca boleh, simpan dan pratinjau 403', (r) =>
      open(async () => {
        role = r
        expect((await (await get()).json()).data.canImport).toBe(false)
        await expect(post()).rejects.toMatchObject({ status: 403 })
        await expect(
          controller.previewController(new Request('http://x', { method: 'POST' })),
        ).rejects.toMatchObject({ status: 403 })
      }),
    )
  })
})
