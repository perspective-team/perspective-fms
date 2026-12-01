// Tes integrasi: butuh DB lokal yang sudah dimigrasi. Semua data uji di dalam withRollback.
import { describe, expect, it } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { p2hTemplatesForClass } from './p2h'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

describe.skipIf(skip)('p2hTemplatesForClass', () => {
  it('cuma template aktif yang memuat kelas itu, item urut sort', async () => {
    await withRollback(async (sql) => {
      await sql`DELETE FROM p2h_template`
      await sql`
        INSERT INTO p2h_template (id, doc_no, revision, title, unit_classes, sort, is_active) VALUES
          ('T-ADT', 'FR.STM.MO-001', '003', 'P2H ADT', '{adt}', 1, true),
          ('T-OLD', NULL, NULL, 'P2H lama', '{adt}', 2, false),
          ('T-DT', NULL, NULL, 'P2H DT', '{dump_truck,water_truck}', 1, true)`
      await sql`
        INSERT INTO p2h_item (template_id, item_key, section_code, section_title, sort, label, pic, danger_code) VALUES
          ('T-ADT', 'rem', 'A', 'Keselamatan', 2, 'Rem', 'Operator', 'AA'),
          ('T-ADT', 'oli', 'B', 'Mesin', 1, 'Oli mesin', NULL, 'A')`

      const adt = await p2hTemplatesForClass(sql, 'adt')
      expect(adt.map((t) => t.id)).toEqual(['T-ADT'])
      expect(adt[0]?.items.map((i) => [i.key, i.dangerCode])).toEqual([
        ['oli', 'A'],
        ['rem', 'AA'],
      ])
      const wt = await p2hTemplatesForClass(sql, 'water_truck')
      expect(wt[0]).toMatchObject({ id: 'T-DT', items: [] })
      expect(await p2hTemplatesForClass(sql, 'genset')).toEqual([])
    })
  })

  it('danger_code di luar AA/A/B/C ditolak', async () => {
    await withRollback(async (sql) => {
      await sql`INSERT INTO p2h_template (id, title, unit_classes) VALUES ('T-X', 'X', '{adt}')`
      await expect(
        sql`INSERT INTO p2h_item (template_id, item_key, label, danger_code) VALUES ('T-X', 'a', 'A', 'Z')`,
      ).rejects.toThrow(/p2h_item_danger_code_check/)
    })
  })
})
