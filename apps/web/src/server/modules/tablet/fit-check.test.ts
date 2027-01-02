// Tes form bugar selamat (D-1): butuh P2H, sekali per sesi, jawaban berisiko = alert fit_to_work (tidak mengunci),
// jawaban aman tanpa alert. Redis/ops/cookie di-mock; sesi ke DB lokal lewat withRollback (butuh `make infra && make seed`).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async () => null),
  hget: vi.fn(async () => at('10:00').toISOString()),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const publishUi = vi.fn(async (_ev: unknown, _unitId?: string) => {})
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async () => {}),
  sendSim: vi.fn(async () => {}),
  publishUi: (ev: unknown, unitId?: string) => publishUi(ev, unitId),
}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => ({}) }))

const { fitCheck } = await import('./tablet.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const OPR = 'OPR-1001'
const FIT = { slept6h: true, medication: false, problem: false, ready: true }

beforeEach(() => publishUi.mockClear())

describe.skipIf(skip)('fit check (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function seed(sql: Db, p2h: Record<string, unknown> | null = {}) {
    current = sql
    await sql`UPDATE operator_session SET logout_at = ${at('05:00')} WHERE logout_at IS NULL AND (unit_id = 'DT-103' OR operator_id = ${OPR})`
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login, p2h)
      VALUES ('DT-103', ${OPR}, ${DAY}, 'DS', ${at('06:00')}, 100, ${p2h === null ? null : sql.json(p2h as never)})
      RETURNING id`
    return { siteId: 'bka', unitId: 'DT-103', operatorId: OPR, sessionId: row?.id ?? 0 }
  }

  it('jawaban aman: tersimpan, tanpa alert', async () => {
    await withRollback(async (sql) => {
      const t = await seed(sql)
      expect(await fitCheck(t, FIT)).toEqual({ fit: true, risks: [] })
      const [row] = await sql<
        { risks: string[] }[]
      >`SELECT risks FROM fit_check WHERE session_id = ${t.sessionId}`
      expect(row?.risks).toEqual([])
      expect(
        await sql`SELECT 1 FROM alert WHERE type = 'fit_to_work' AND ref_id = ${t.sessionId}`,
      ).toHaveLength(0)
      // cuma kabar antrean approval, tanpa alert
      expect(publishUi.mock.calls).toEqual([[{ type: 'p2h_updated', data: { unitId: 'DT-103' } }, undefined]])
    })
  })

  it('jawaban berisiko: alert peringatan ke control room, judul menyebut risikonya', async () => {
    await withRollback(async (sql) => {
      const t = await seed(sql)
      const r = await fitCheck(t, { ...FIT, slept6h: false, ready: false })
      expect(r).toEqual({ fit: false, risks: ['slept6h', 'ready'] })
      const [a] = await sql<{ severity: string; title: string; targetRoles: string[]; refTable: string }[]>`
        SELECT severity, title, target_roles, ref_table FROM alert WHERE type = 'fit_to_work' AND ref_id = ${t.sessionId}`
      expect(a).toEqual({
        severity: 'warning',
        title: 'DT-103: operator belum fit (tidur kurang dari 6 jam, belum siap bekerja)',
        targetRoles: ['dispatcher', 'safety'],
        refTable: 'operator_session',
      })
      expect(publishUi).toHaveBeenCalledWith(expect.objectContaining({ type: 'alert' }), 'DT-103')
    })
  })

  it('belum P2H: ditolak; dikirim dua kali: ditolak', async () => {
    await withRollback(async (sql) => {
      const noP2h = await seed(sql, null)
      await expect(fitCheck(noP2h, FIT)).rejects.toMatchObject({ code: 'P2H_REQUIRED' })
    })
    await withRollback(async (sql) => {
      const t = await seed(sql)
      await fitCheck(t, FIT)
      await expect(fitCheck(t, FIT)).rejects.toMatchObject({ code: 'FIT_CHECK_DONE' })
    })
  })
})
