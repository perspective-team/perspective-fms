// Filter alert per role: role buatan sendiri menerima alert role dasarnya, id role-nya sendiri tidak pernah jadi target.
// DB lokal lewat withRollback (butuh `make site-add SITE=bka`).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import type { BuiltinRole } from '@fms/shared'
import ExcelJS from 'exceljs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bindTx } from '@/server/test-db-mock'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('@/server/ops', () => ({ publishUi: vi.fn(), publishOps: vi.fn(), sendSim: vi.fn() }))
// hari jauh di depan supaya cuma alert tes yang masuk periode
const NOW = new Date('2030-01-15T06:00:00Z')
vi.mock('../units/units.controller', () => ({ siteNow: async () => NOW }))
let baseRole: BuiltinRole = 'safety'
vi.mock('../../auth/guard', () => ({
  requireAccess: async () => ({ userId: 'u1', name: 'Uji', role: 'c_1a2b3c4d', baseRole }),
}))

const c = await import('./alerts.controller')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

async function open(fn: (id: Record<'safety' | 'dispatcher', number>) => Promise<void>): Promise<void> {
  await withRollback(async (sql: Db) => {
    const rows = await sql<{ id: number; title: 'safety' | 'dispatcher' }[]>`
      INSERT INTO alert (type, severity, title, target_roles, created_at) VALUES
        ('system', 'info', 'safety', '{safety}', ${NOW}), ('system', 'info', 'dispatcher', '{dispatcher}', ${NOW})
      RETURNING id, title`
    bindTx(sql)
    try {
      await fn(
        Object.fromEntries(rows.map((r) => [r.title, r.id])) as Record<'safety' | 'dispatcher', number>,
      )
    } finally {
      bindTx(null)
    }
  })
}

async function list(): Promise<{ ids: number[]; open: number }> {
  const res = await c.listController(new Request('http://x/api/alerts?type=system&limit=100'))
  const { data } = (await res.json()) as { data: { items: { id: number }[]; open: number } }
  return { ids: data.items.map((a) => a.id), open: data.open }
}

const note = () => new Request('http://x', { method: 'POST', body: JSON.stringify({ note: 'uji' }) })

describe.skipIf(skip)('alert disaring memakai role dasar', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })

  it.each([
    ['safety', 'dispatcher'],
    ['dispatcher', 'safety'],
  ] as const)('role dasar %s: alert %s tidak tampil, tidak bisa dibuka atau ditindak', (own, other) =>
    open(async (id) => {
      baseRole = own
      const { ids } = await list()
      expect(ids).toContain(id[own])
      expect(ids).not.toContain(id[other])
      expect((await c.detailController(String(id[own]))).status).toBe(200)
      expect((await c.actionController(note(), String(id[own]), 'note')).status).toBe(200)
      await expect(c.detailController(String(id[other]))).rejects.toMatchObject({ status: 404 })
      await expect(c.actionController(note(), String(id[other]), 'note')).rejects.toMatchObject({
        status: 404,
      })
    }),
  )

  it('catatan kepanjangan ditolak, body kosong dibaca sebagai tanpa isi', () =>
    open(async (id) => {
      baseRole = 'safety'
      const long = new Request('http://x', {
        method: 'POST',
        body: JSON.stringify({ note: 'a'.repeat(501) }),
      })
      await expect(c.actionController(long, String(id.safety), 'resolve')).rejects.toThrow()
      // body kosong lolos validasi dan sampai ke aturan service
      const empty = new Request('http://x', { method: 'POST' })
      await expect(c.actionController(empty, String(id.safety), 'note')).rejects.toMatchObject({
        status: 400,
        message: 'Catatan masih kosong. Tulis catatan lalu kirim lagi.',
      })
    }))

  it('role dasar admin melihat semua, jumlah terbuka ikut disaring', () =>
    open(async (id) => {
      baseRole = 'admin'
      const all = await list()
      expect(all.ids).toEqual(expect.arrayContaining([id.safety, id.dispatcher]))
      baseRole = 'manager'
      const manager = await list()
      expect(manager.ids).not.toContain(id.safety)
      expect(all.open - manager.open).toBeGreaterThanOrEqual(2)
    }))

  it('export Excel: ikut filter, pencarian, dan hak role yang sama dengan daftar', () =>
    open(async () => {
      const titles = async (role: BuiltinRole, q: string) => {
        baseRole = role
        const res = await c.listController(
          new Request(`http://x/api/alerts?type=system&status=open&format=xlsx&q=${q}`),
        )
        expect(res.headers.get('content-disposition')).toMatch(/alert-\d{4}-\d{2}-\d{2}\.xlsx/)
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(await res.arrayBuffer())
        const col = wb.getWorksheet('Alert')?.getColumn(5).values ?? []
        return col.slice(5)
      }
      expect(await titles('safety', '')).toContain('safety')
      expect(await titles('safety', '')).not.toContain('dispatcher')
      expect(await titles('admin', 'dispatcher')).toEqual(['dispatcher'])
    }))
})
