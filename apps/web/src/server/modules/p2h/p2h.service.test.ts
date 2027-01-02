// Approval P2H dari kirim sampai softcopy: siapa yang boleh jalan, apa yang tersimpan, apa yang terbaca publik.
// Redis, ops/sim di-mock; sesi ke DB lokal lewat withFleetRollback (butuh `make infra && make seed`).
import type { Db } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { KEYS } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
let now = at('02:00')
const store = new Map<string, string>()
vi.mock('@/server/redis', () => ({
  redis: () => ({
    set: async () => 'OK',
    get: async (k: string) => store.get(k) ?? null,
    hget: async () => now.toISOString(),
  }),
}))
const published: Record<string, unknown>[] = []
vi.mock('@/server/ops', () => ({
  publishOps: async (e: Record<string, unknown>) => void published.push(e),
  sendSim: async () => {},
  publishUi: async () => {},
}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => ({}) }))

const qrLink = vi.fn(async (_link: string) => Buffer.from('png'))
vi.mock('qrcode', () => ({ default: { toBuffer: (link: string) => qrLink(link) } }))

const tablet = await import('../tablet/tablet.service')
const p2h = await import('./p2h.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const BOSS = { userId: 'u-boss', name: 'Pak Approval' } as Parameters<typeof p2h.approve>[1]
const FIT = { slept6h: true, medication: false, problem: false, ready: true }
const statuses = () => published.filter((e) => e.type === 'status_set')

beforeEach(() => {
  now = at('02:00')
  published.length = 0
  store.clear()
})

describe.skipIf(skip)('approval P2H (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  const run = (fn: (sql: Db) => Promise<void>) =>
    withFleetRollback(async (sql) => {
      current = sql
      await sql`UPDATE operator_session SET logout_at = login_at WHERE logout_at IS NULL`
      await sql`DELETE FROM breakdown WHERE status <> 'resolved'`
      await sql`DELETE FROM p2h_template`
      await sql`
        INSERT INTO p2h_template (id, doc_no, revision, title, unit_classes, danger_codes) VALUES
          ('T-DT', 'FR-X', '003', 'P2H uji', '{dump_truck}',
           ${sql.json({ AA: { action: 'stop', label: 'Stop' }, A: { action: 'fix_24h', label: '1 x 24 jam' } })})`
      await sql`
        INSERT INTO p2h_item (template_id, item_key, section_code, section_title, sort, label, danger_code) VALUES
          ('T-DT', 'a', 'A', 'Luar', 1, 'Rem', 'AA'), ('T-DT', 'b', 'A', 'Luar', 2, 'Lampu kabin', 'A')`
      await fn(sql)
    })

  async function login(sql: Db, unitId: string, operatorId: string) {
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at)
      VALUES (${unitId}, ${operatorId}, ${DAY}, 'DS', ${at('01:00')}) RETURNING id`
    store.set(KEYS.liveUnit(unitId), JSON.stringify({ id: unitId, st: 'standby', rs: 'S04' }))
    return { siteId: 'bka', unitId, operatorId, sessionId: Number(r?.id) }
  }
  type T = Awaited<ReturnType<typeof login>>
  const idOf = async (t: T) => (await tablet.state(t)).p2h.approval?.id ?? 0
  /** P2H + form bugar terkirim, menunggu approval */
  async function submitted(sql: Db, unitId = 'DT-103', op = 'OPR-1001', ok = true, fit = FIT) {
    const t = await login(sql, unitId, op)
    await tablet.p2h(t, { a: true, b: ok }, ok ? {} : { b: 'mati' })
    await tablet.fitCheck(t, fit)
    return { t, id: await idOf(t) }
  }

  it('belum disetujui: Mulai kerja ditolak dan unit tetap S04; sesudah disetujui unit S06 dan boleh jalan', async () => {
    await run(async (sql) => {
      const { t, id } = await submitted(sql)
      await expect(tablet.startWork(t)).rejects.toMatchObject({ status: 409, code: 'P2H_WAITING' })
      expect(statuses()).toEqual([])
      expect(await p2h.approve([id], BOSS)).toEqual({ approved: [id], skipped: 0 })
      expect(statuses()).toMatchObject([{ unitId: 'DT-103', status: 'standby', reasonCode: 'S06' }])
      expect((await tablet.state(t)).p2h.approval).toMatchObject({
        status: 'approved',
        decidedByName: 'Pak Approval',
      })
      expect((await tablet.startWork(t)).status).toBe('operating')
      expect(
        await sql`SELECT 1 FROM audit_log WHERE action = 'p2h_approve' AND actor = 'u-boss' AND entity_id = 'DT-103'`,
      ).toHaveLength(1)
    })
  })

  it('status sesudah disetujui: pilihan operator dibiarkan, status sisa sebelum login diganti S06', async () => {
    await run(async (sql) => {
      const live = (rs: string, since: Date) =>
        store.set(KEYS.liveUnit('DT-103'), JSON.stringify({ id: 'DT-103', st: 'standby', rs, since }))
      const { t, id } = await submitted(sql)
      live('S01', at('01:30'))
      await p2h.approve([id], BOSS)
      expect(statuses()).toEqual([])
      await sql`UPDATE operator_session SET logout_at = ${at('02:00')} WHERE id = ${t.sessionId}`
      const next = await submitted(sql)
      live('S14', at('00:30'))
      await p2h.approve([next.id], BOSS)
      expect(statuses()).toMatchObject([{ status: 'standby', reasonCode: 'S06' }])
    })
  })

  it('disetujui dua kali: yang kedua 409, nama dan QR yang pertama tetap', async () => {
    await run(async (sql) => {
      const { id } = await submitted(sql)
      await p2h.approve([id], BOSS)
      const [before] = await sql`SELECT token, decided_by FROM p2h_submission WHERE id = ${id}`
      await expect(p2h.approve([id], { ...BOSS, userId: 'u-lain' })).rejects.toMatchObject({ status: 409 })
      await expect(p2h.reject(id, 'terlambat', BOSS)).rejects.toMatchObject({ status: 409 })
      expect((await sql`SELECT token, decided_by FROM p2h_submission WHERE id = ${id}`)[0]).toEqual(before)
    })
  })

  it('operator belum isi bugar atau sudah keluar: tidak bisa diputuskan', async () => {
    await run(async (sql) => {
      const t = await login(sql, 'DT-103', 'OPR-1001')
      await tablet.p2h(t, { a: true, b: true }, {})
      const id = await idOf(t)
      await expect(p2h.approve([id], BOSS)).rejects.toMatchObject({ status: 409 })
      await tablet.fitCheck(t, FIT)
      expect((await p2h.list()).map((r) => r.id)).toEqual([id])
      await sql`UPDATE operator_session SET logout_at = ${at('03:00')} WHERE id = ${t.sessionId}`
      await expect(p2h.approve([id], BOSS)).rejects.toMatchObject({ status: 409 })
      expect(await p2h.list()).toEqual([])
      expect(await p2h.list(DAY)).toMatchObject([{ id, status: 'cancelled' }])
    })
  })

  it('setujui sekaligus: yang ada temuan atau bugarnya berisiko dilewati', async () => {
    await run(async (sql) => {
      const clean = await submitted(sql, 'DT-103', 'OPR-1001')
      const finding = await submitted(sql, 'DT-104', 'OPR-1002', false)
      const tired = await submitted(sql, 'DT-105', 'OPR-1003', true, { ...FIT, slept6h: false })
      const ids = [clean.id, finding.id, tired.id]
      expect(await p2h.approve(ids, BOSS)).toEqual({ approved: [clean.id], skipped: 2 })
      expect(await p2h.list()).toMatchObject([
        { id: finding.id, findings: 1, fitRisks: 0 },
        { id: tired.id, findings: 0, fitRisks: 1 },
      ])
      // dibuka satu per satu tetap bisa
      expect(await p2h.approve([finding.id], BOSS)).toEqual({ approved: [finding.id], skipped: 0 })
    })
  })

  it('ditolak: isi ulang di sesi yang sama, kiriman lama tersimpan, form bugar tidak diulang', async () => {
    await run(async (sql) => {
      const { t, id } = await submitted(sql)
      await p2h.reject(id, 'foto ban tidak cocok', BOSS)
      const s = await tablet.state(t)
      expect(s.p2h).toMatchObject({
        done: false,
        approval: { status: 'rejected', rejectReason: 'foto ban tidak cocok' },
      })
      expect(s.fitCheck.done).toBe(true)
      await expect(tablet.startWork(t)).rejects.toMatchObject({ code: 'P2H_REQUIRED' })
      await tablet.p2h(t, { a: true, b: true }, {})
      const next = await idOf(t)
      expect(next).not.toBe(id)
      await p2h.approve([next], BOSS)
      expect(await p2h.list(DAY)).toMatchObject([
        { id, status: 'rejected' },
        { id: next, status: 'approved' },
      ])
    })
  })

  it('ditolak karena HM salah ketik: HM akhir operator sebelumnya ditarik, HM yang benar bisa diisi', async () => {
    await run(async (sql) => {
      await sql`DELETE FROM operator_session WHERE unit_id = 'DT-103'`
      const base = 100
      const [prev] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, end_reason, hm_login, summary)
        VALUES ('DT-103', 'OPR-1002', ${DAY}, 'DS', ${at('00:00')}, ${at('00:50')}, 'shift_end', ${base}, '{"hmEnd": null}') RETURNING id`
      const t = await login(sql, 'DT-103', 'OPR-1001')
      await tablet.p2h(t, { a: true, b: true }, {}, undefined, base + 9)
      await tablet.fitCheck(t, FIT)
      const prevHm = async () =>
        (await sql`SELECT hm_logout::float8 AS hm FROM operator_session WHERE id = ${prev?.id ?? 0}`)[0]?.hm
      expect(await prevHm()).toBe(base + 9)
      await p2h.reject(await idOf(t), 'HM salah', BOSS)
      expect(await prevHm()).toBeNull()
      await tablet.p2h(t, { a: true, b: true }, {}, undefined, base + 1)
      expect(await prevHm()).toBe(base + 1)
    })
  })

  it('QR: alamat yang dipakai membuka aplikasi (di belakang proxy ikut https), 404 sebelum disetujui', async () => {
    await run(async (sql) => {
      const { t, id } = await submitted(sql)
      const req = new Request('http://localhost:3000/bka/api/tablet/p2h/qr', {
        headers: {
          host: 'localhost:3000',
          'x-forwarded-host': 'fms.contoh.id',
          'x-forwarded-proto': 'https',
        },
      })
      await expect(p2h.qr(req, id)).rejects.toMatchObject({ status: 404 })
      await expect(p2h.sessionQr(req, t.sessionId)).rejects.toMatchObject({ status: 404 })
      await p2h.approve([id], BOSS)
      expect((await p2h.sessionQr(req, t.sessionId)).headers.get('content-type')).toBe('image/png')
      const [row] = await sql<{ token: string }[]>`SELECT token FROM p2h_submission WHERE id = ${id}`
      expect(qrLink).toHaveBeenCalledWith(`https://fms.contoh.id/bka/p2h-doc/${row?.token}`)
      await p2h.qr(new Request('http://10.0.0.5:3340/x', { headers: { host: '10.0.0.5:3340' } }), id)
      expect(qrLink).toHaveBeenLastCalledWith(`http://10.0.0.5:3340/bka/p2h-doc/${row?.token}`)
    })
  })

  it('temuan stop operasi: tersimpan sebagai tidak lolos, tidak masuk antrean', async () => {
    await run(async (sql) => {
      const t = await login(sql, 'DT-103', 'OPR-1001')
      await tablet.p2h(t, { a: false, b: true }, { a: 'blong' })
      expect(await p2h.list()).toEqual([])
      expect(await p2h.list(DAY)).toMatchObject([{ status: 'failed', findings: 1 }])
      // breakdown-nya tidak sempat tercatat: unit tetap tertahan, dan kirim ulang membuatnya
      await sql`DELETE FROM breakdown WHERE unit_id = 'DT-103' AND status <> 'resolved'`
      await expect(tablet.startWork(t)).rejects.toMatchObject({ status: 409, code: 'P2H_FAILED' })
      const again = await tablet.p2h(t, { a: false, b: true }, { a: 'blong' })
      expect(again).toMatchObject({ ok: false, failed: ['a'], breakdownId: expect.any(Number) })
      await expect(tablet.startWork(t)).rejects.toMatchObject({ code: 'P2H_FAILED' })
    })
  })

  it('softcopy: isi beku, berlaku sampai shift selesai, tanpa NIK dan form bugar', async () => {
    await run(async (sql) => {
      const { t, id } = await submitted(sql, 'DT-103', 'OPR-1001', false, { ...FIT, medication: true })
      expect(await p2h.doc('A'.repeat(22))).toBeNull()
      await p2h.approve([id], BOSS)
      const [row] = await sql<{ token: string }[]>`SELECT token FROM p2h_submission WHERE id = ${id}`
      const token = row?.token ?? ''
      expect(token).toMatch(/^[\w-]{22}$/)
      await sql`UPDATE p2h_item SET label = 'Diganti'`
      await sql`UPDATE operator SET full_name = 'Nama baru', employee_no = 'NIK-RAHASIA' WHERE id = 'OPR-1001'`
      const d = await p2h.doc(token)
      expect(d).toMatchObject({ unitId: 'DT-103', approvedByName: 'Pak Approval', valid: true })
      expect(d?.form.items.map((i) => [i.label, i.ok, i.reason])).toEqual([
        ['Rem', true, null],
        ['Lampu kabin', false, 'mati'],
      ])
      expect(Object.keys(d ?? {}).sort()).toEqual([
        'approvedAt',
        'approvedByName',
        'form',
        'operatorName',
        'sessionOpen',
        'shiftCode',
        'shiftDate',
        'submittedAt',
        'unitId',
        'valid',
      ])
      expect(JSON.stringify(d)).not.toMatch(/NIK-RAHASIA|Nama baru|medication|OPR-1001/)
      now = at('23:00')
      expect((await p2h.doc(token))?.valid).toBe(false)
      now = at('02:00')
      await sql`UPDATE operator_session SET logout_at = ${at('03:00')} WHERE id = ${t.sessionId}`
      expect((await p2h.doc(token))?.valid).toBe(false)
    })
  })
})
