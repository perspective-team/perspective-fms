// UPDATE corrective_action sungguhan: cuma kolom yang dikirim berubah, done_at diisi sekali (#47).
// DB lokal lewat withRollback (butuh `make migrate && pnpm seed`).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))
const repo = await import('./corrective-actions.repository')

const ready = await dbReady()
const T0 = new Date('2026-11-07T02:00:00Z')
const T1 = new Date('2026-11-07T03:00:00Z')
const T2 = new Date('2026-11-07T04:00:00Z')

describe.skipIf(!ready && Boolean(process.env.CI))('corrective_action update (DB sungguhan)', () => {
  it('edit field beda tidak saling nimpa, done_at sekali, deskripsi kosong = null', async () => {
    await withRollback(async (sql) => {
      current = sql
      try {
        const [u] = await sql<{ id: string }[]>`SELECT id FROM app_user LIMIT 1`
        const id = await repo.insert({
          problemKey: 'dc:D01',
          problemLabel: 'Tes',
          title: 'Judul awal',
          description: 'Deskripsi',
          pic: 'Budi',
          dueDate: '2026-11-20',
          baselineHours: 1,
          baselineWindowH: 24,
          createdBy: u?.id ?? 'admin',
          at: T0,
        })
        // A ganti PIC, B tandai selesai: dua-duanya bertahan
        expect(await repo.update(id, { pic: 'Sari' }, T1)).toBe(true)
        await repo.update(id, { status: 'done' }, T1)
        await repo.update(id, { title: 'Judul baru', description: '' }, T2)
        const r = await repo.find(id)
        expect(r).toMatchObject({ pic: 'Sari', status: 'done', title: 'Judul baru', description: null })
        expect(r?.doneAt?.toISOString()).toBe(T1.toISOString())
        await repo.update(id, { status: 'in_progress' }, T2)
        expect((await repo.find(id))?.doneAt).toBeNull()
        expect(await repo.update(999_999_999, { pic: 'X' }, T2)).toBe(false)
      } finally {
        current = null
      }
    })
  })
})
