// Tes riwayat unit: gaps-and-islands log status, total per status, breakdown dengan kolom HM, ritase per hari,
// operator, dan jendela hari kalender WITA. DB lokal lewat withRollback, data di tahun 2020 supaya tidak
// bercampur data simulator.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { getUnitHistory, historyDayStarts } = await import('./history.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const NOW = new Date('2020-03-02T05:00:00.000Z') // 2 Mar 13.00 WITA
const at = (iso: string) => new Date(iso)
const D1 = at('2020-02-29T16:00:00.000Z') // 1 Mar 00.00 WITA
const D2 = at('2020-03-01T16:00:00.000Z') // 2 Mar 00.00 WITA

describe('historyDayStarts', () => {
  const day = (iso: string) => at(iso).getTime()
  it('rentang 2 jam = 1 baris, lewat tengah malam = 2 baris, akhir tepat tengah malam tidak menambah baris', () => {
    expect(historyDayStarts(at('2020-03-01T01:00:00Z'), at('2020-03-01T03:00:00Z'))).toEqual([
      day('2020-02-29T16:00:00Z'),
    ])
    // shift malam 18.00 sampai 02.00 WITA
    expect(historyDayStarts(at('2020-03-01T10:00:00Z'), at('2020-03-01T18:00:00Z'))).toEqual([
      day('2020-02-29T16:00:00Z'),
      day('2020-03-01T16:00:00Z'),
    ])
    expect(historyDayStarts(D1, D2)).toEqual([D1.getTime()])
    // rentang kosong (awal = akhir) tetap 1 baris
    expect(historyDayStarts(D2, D2)).toEqual([D2.getTime()])
  })
  it('92 hari = 93 baris paling banyak', () => {
    expect(historyDayStarts(at('2020-01-01T01:00:00Z'), at('2020-04-02T01:00:00Z'))).toHaveLength(93)
  })
})

describe.skipIf(skip)('riwayat unit (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('menggabung log berurutan, memotong ke jendela, dan menghitung total persis', async () => {
    await withRollback(async (sql) => {
      current = sql
      const log = (status: string, from: string, to: string | null, reason: string | null = null) => sql`
        INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, operator_id, shift_date, shift_code)
        VALUES ('DT-101', ${status}, ${reason}, ${at(from)}, ${to ? at(to) : null}, 'OPR-1001', '2020-03-01', 'DS')`
      // 1 Mar 00.00 WITA = 29 Feb 16.00 UTC; baris pertama mulai sebelum jendela 2 hari
      await log('standby', '2020-02-29T15:00:00Z', '2020-02-29T17:00:00Z', 'S06')
      await log('operating', '2020-02-29T17:00:00Z', '2020-02-29T18:00:00Z')
      await log('operating', '2020-02-29T18:00:00Z', '2020-02-29T19:00:00Z')
      await log('delay', '2020-02-29T19:00:00Z', '2020-02-29T19:01:00Z', 'D01')
      await log('operating', '2020-02-29T19:01:00Z', '2020-02-29T20:00:00Z')
      await sql`
        INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at, hm_at_report, hm_at_resolve, engine_seconds)
        VALUES ('DT-101', 'B01', 'dispatcher', 'resolved', ${at('2020-03-01T02:00:00Z')}, ${at('2020-03-01T03:30:00Z')}, 1234.5, 1236.0, 900)`
      await sql`
        INSERT INTO cycle (unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload)
        SELECT 'DT-101', code, '2020-03-01', 'DS', ${at('2020-03-01T01:00:00Z')}, ${at('2020-03-01T01:20:00Z')}, 20
        FROM material LIMIT 1`

      const h = await getUnitHistory('DT-101', D1, NOW)
      expect(h.from).toBe('2020-02-29T16:00:00.000Z')
      expect(h.days.map((d) => d.date)).toEqual(['2020-03-01', '2020-03-02'])
      expect(h.days[0]?.ritase).toBe(1)
      // standby dipotong ke awal jendela (1 jam), operasi 3 jam dikurangi delay 1 menit
      expect(Object.fromEntries(h.totals.map((t) => [t.status, t.seconds]))).toEqual({
        standby: 3600,
        operating: 3 * 3600 - 60,
        delay: 60,
      })
      // bar harian: delay 1 menit diserap, dua log operasi berurutan jadi satu
      expect(h.days[0]?.segments.map((s) => s.status)).toEqual(['standby', 'operating'])
      expect(h.days[1]?.segments).toEqual([])
      // kejadian: hanya non-operasi >= 5 menit, terbaru dulu
      expect(h.events.map((e) => [e.status, e.reasonCode, e.seconds])).toEqual([['standby', 'S06', 3600]])
      expect(h.events[0]?.reasonName).toBeTruthy()
      const b = h.breakdowns[0]
      expect(b).toMatchObject({ hmAtReport: 1234.5, hmAtResolve: 1236, engineSeconds: 900, seconds: 5400 })
      expect(b?.categoryName).toBeTruthy()
    })
  })

  it('rentang satu hari penuh berhenti di akhir hari dan menghitung kali per status', async () => {
    await withRollback(async (sql) => {
      current = sql
      const log = (status: string, from: string, to: string) => sql`
        INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
        VALUES ('DT-101', ${status}, ${at(from)}, ${at(to)}, '2020-03-01', 'DS')`
      await log('delay', '2020-03-01T01:00:00Z', '2020-03-01T01:10:00Z')
      await log('delay', '2020-03-01T02:00:00Z', '2020-03-01T02:10:00Z')
      await log('delay', '2020-03-01T17:00:00Z', '2020-03-01T17:10:00Z') // 2 Mar WITA, di luar Kemarin
      const h = await getUnitHistory('DT-101', D1, D2)
      expect([h.from, h.to]).toEqual(['2020-02-29T16:00:00.000Z', '2020-03-01T16:00:00.000Z'])
      expect(h.days.map((d) => d.date)).toEqual(['2020-03-01'])
      expect(h.totals).toEqual([{ status: 'delay', seconds: 1200, times: 2 }])
    })
  })

  it('unit tidak dikenal = 404', async () => {
    await withRollback(async (sql) => {
      current = sql
      await expect(getUnitHistory('DT-999', D1, NOW)).rejects.toMatchObject({ status: 404 })
    })
  })
})
