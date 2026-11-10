import { describe, expect, it } from 'vitest'
import { createDb } from './client'

const url = process.env.DATABASE_URL ?? 'postgres://fms:fms_dev_pw@localhost:5433/fms'

describe('createDb', () => {
  it('kolom jadi camelCase, key JSON tetap, numeric & bigint jadi number, date tetap string', async () => {
    const sql = createDb(url, { max: 1 })
    try {
      const [r] = await sql<{ someColumn: number; data: Record<string, number>; big: number; d: string }[]>`
        SELECT 1.5::numeric AS some_column, '{"load_min": 3.1}'::jsonb AS data, 42::bigint AS big, '2026-11-05'::date AS d`
      expect(r?.someColumn).toBe(1.5)
      expect(r?.data).toEqual({ load_min: 3.1 })
      expect(r?.big).toBe(42)
      expect(r?.d).toBe('2026-11-05')
    } finally {
      await sql.end()
    }
  })

  it('readOnly: tulis ditolak dengan kode 25006', async () => {
    const sql = createDb(url, { max: 1, readOnly: true })
    try {
      // CREATE TABLE, bukan UPDATE tabel asli: DB CI tidak di-migrate
      await expect(sql`CREATE TABLE ro_check (id int)`).rejects.toMatchObject({ code: '25006' })
    } finally {
      await sql.end()
    }
  })
})
