// Tes hasil seed histori (baca DB yang sudah di-seed, jalankan `pnpm seed` / `make seed` dulu): sesi operator
// simulasi per shift histori dengan jeda login yang sama dengan simulator, ringkasan sama dengan sessionSummary.
import { INITIAL_SCHEDULE, LATE_GRACE_MIN, shiftByDateIn } from '@fms/domain'
import type { SessionSummary, ShiftCode } from '@fms/shared'
import { beforeAll, describe, expect, it } from 'vitest'
import { sessionSummary } from '../repo/sessions'
import { dbReady, withRollback } from '../test-db'
import { backfillHistoryHm } from './history'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

type Row = {
  id: number
  unitId: string
  operatorId: string
  loginAt: Date
  logoutAt: Date | null
  endReason: string | null
  hmLogin: number | null
  hmLogout: number | null
  summary: SessionSummary | null
}

describe.skipIf(skip)('seed histori: sesi operator simulasi', () => {
  let shift: { date: string; code: ShiftCode } | null = null

  beforeAll(async () => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
    shift = await withRollback(async (sql) => {
      const [s] = await sql<{ shiftDate: string; shiftCode: ShiftCode }[]>`
        SELECT shift_date, shift_code FROM operator_session
        WHERE source = 'sim' AND end_reason = 'shift_end'
        GROUP BY shift_date, shift_code ORDER BY shift_date, shift_code OFFSET 1 LIMIT 1`
      return s ? { date: s.shiftDate, code: s.shiftCode } : null
    })
    if (!shift) throw new Error('Belum ada sesi sim histori. Jalankan make seed ulang, lalu ulangi tes ini.')
  })

  const sessionsOf = (sql: Parameters<Parameters<typeof withRollback>[0]>[0]) => {
    if (!shift) throw new Error('shift uji belum ada')
    return sql<Row[]>`
      SELECT id, unit_id, operator_id, login_at, logout_at, end_reason, hm_login, hm_logout, summary
      FROM operator_session
      WHERE source = 'sim' AND shift_date = ${shift.date} AND shift_code = ${shift.code}`
  }

  it('tiap shift histori: satu sesi sim per operator terjadwal', async () => {
    await withRollback(async (sql) => {
      if (!shift) throw new Error('shift uji belum ada')
      const s = shiftByDateIn(INITIAL_SCHEDULE, shift.date, shift.code)
      const crew = shift.code === 'DS' ? 'A' : 'B'
      const roster = await sql<{ operatorId: string }[]>`
        SELECT r.operator_id FROM unit_roster r JOIN unit u ON u.id = r.unit_id
        WHERE r.crew = ${crew} AND u.devices->>'tablet' IS NOT NULL`
      const rows = await sessionsOf(sql)
      expect(rows).toHaveLength(roster.length)
      expect(rows).toHaveLength(33) // 35 unit seed bka (excavator dihapus 10 Des): 33 ber-tablet
      expect(new Set(rows.map((r) => r.operatorId)).size).toBe(rows.length)
      expect(new Set(rows.map((r) => r.operatorId))).toEqual(new Set(roster.map((r) => r.operatorId)))
      for (const r of rows) {
        expect(r.endReason).toBe('shift_end')
        expect(r.hmLogin).toBeNull()
        expect(r.hmLogout).toBeNull()
        expect(r.logoutAt?.getTime()).toBe(s.end.getTime())
        const delay = (r.loginAt.getTime() - s.start.getTime()) / 1000
        expect(delay).toBeGreaterThanOrEqual(120)
        expect(delay).toBeLessThanOrEqual(1680)
      }
    })
  })

  it('sekitar 15% terlambat di 30 hari', async () => {
    await withRollback(async (sql) => {
      const rows = await sql<{ shiftDate: string; shiftCode: ShiftCode; loginAt: Date }[]>`
        SELECT shift_date, shift_code, login_at FROM operator_session WHERE source = 'sim' AND end_reason = 'shift_end'`
      const late = rows.filter((r) => {
        const start = shiftByDateIn(INITIAL_SCHEDULE, r.shiftDate, r.shiftCode).start.getTime()
        return r.loginAt.getTime() - start > LATE_GRACE_MIN * 60_000
      }).length
      expect(rows.length).toBeGreaterThan(1000)
      expect(late / rows.length).toBeGreaterThanOrEqual(0.1)
      expect(late / rows.length).toBeLessThanOrEqual(0.2)
    })
  })

  it('ringkasan sama dengan sessionSummary', async () => {
    await withRollback(async (sql) => {
      const rows = await sessionsOf(sql)
      for (const unitId of ['DT-101', 'GR-01']) {
        const r = rows.find((x) => x.unitId === unitId)
        if (!r?.summary || !r.logoutAt) throw new Error(`sesi ${unitId} tidak ada`)
        const live = await sessionSummary(sql, {
          unitId,
          from: r.loginAt,
          to: r.logoutAt,
          hmStart: null,
          hmEnd: null,
        })
        const { production, ...rest } = r.summary
        const { production: liveProd, ...liveRest } = live
        expect(rest, unitId).toEqual(liveRest)
        expect(production?.length ?? null, unitId).toBe(liveProd?.length ?? null)
        for (const [i, p] of (production ?? []).entries()) {
          const q = liveProd?.[i]
          expect(p.material).toBe(q?.material)
          expect(p.unit).toBe(q?.unit)
          expect(p.qty).toBeCloseTo(q?.qty ?? 0, 2)
        }
      }
    })
  })
})

describe.skipIf(skip)('seed histori: HM breakdown dan isi BBM', () => {
  it('breakdown histori tanpa HM dapat HM dari jam mesin, di bawah HM jangkar', async () => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
    await withRollback(async (sql) => {
      const [f] = await sql<{ hourStart: Date }[]>`
        SELECT min(hour_start) AS hour_start FROM fuel_hourly WHERE unit_id = 'DT-103' AND engine_s > 0`
      if (!f?.hourStart) throw new Error('fuel_hourly DT-103 kosong. Jalankan make seed ulang.')
      const [cat] = await sql<{ code: string }[]>`SELECT code FROM breakdown_category LIMIT 1`
      const [b] = await sql<{ id: number }[]>`
        INSERT INTO breakdown (unit_id, category_code, source, status, reported_at, resolved_at)
        VALUES ('DT-103', ${cat?.code ?? ''}, 'backfill', 'resolved', ${f.hourStart},
          ${new Date(f.hourStart.getTime() + 2 * 3_600_000)})
        RETURNING id`
      await backfillHistoryHm(sql)
      const [row] = await sql<
        { hmAtReport: string | null; hmAtResolve: string | null; engineSeconds: number | null }[]
      >`SELECT hm_at_report, hm_at_resolve, engine_seconds FROM breakdown WHERE id = ${b?.id ?? 0}`
      const [a] = await sql<{ hm0: string }[]>`
        SELECT coalesce((SELECT hm FROM telemetry WHERE unit_id = u.id AND hm IS NOT NULL ORDER BY ts LIMIT 1),
          u.hm_start) AS hm0
        FROM unit u WHERE id = 'DT-103'`
      expect(row?.hmAtReport).not.toBeNull()
      expect(Number(row?.hmAtReport)).toBeLessThan(Number(a?.hm0))
      expect(Number(row?.hmAtResolve)).toBeGreaterThanOrEqual(Number(row?.hmAtReport))
      expect(row?.engineSeconds).toBeGreaterThan(0)
    })
  })
})
