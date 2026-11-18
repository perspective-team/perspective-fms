// Tes CRUD Master Data (unit, operator, kode delay, pesan cepat). DB lokal lewat withRollback
// (butuh `make migrate` + seed); tidak ada yang tersisa sesudah tes.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'ready', hget: async () => null }) }))
const ops: { type: string; unitId?: string }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (e: { type: string; unitId?: string }) => {
    ops.push(e)
  }),
}))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./master.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const ACTOR = 'admin'

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    bindTx(sql)
    try {
      return await fn(sql)
    } finally {
      bindTx(null)
    }
  })
}

type Failure = { status: number; code: string; message: string }
async function fail(p: Promise<unknown>): Promise<Failure> {
  try {
    await p
  } catch (e) {
    return e as Failure
  }
  throw new Error('harusnya gagal')
}

const UNIT = {
  id: 'DT-990',
  modelId: 'HD785-7',
  year: 2024,
  hmStart: 10,
  gpsImei: null,
  fuelFlowMeter: null,
  dashcam: null,
  tablet: 'TAB-990',
  isActive: true,
}
const OPERATOR = {
  id: 'OPR-9901',
  name: 'Tes C2b',
  employeeNo: null,
  crew: 'A' as const,
  role: 'operator' as const,
  title: null,
  simperNumber: 'SIM-1',
  simperPermits: 'HD785, PC2000',
  simperExpiry: '2027-12-31',
  isActive: true,
}

describe.skipIf(skip)('master service', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('unit: tambah (kelas dari model, chat unit), ubah, hapus + audit', async () => {
    await open(async (sql) => {
      await service.createUnit(UNIT, ACTOR)
      const [u] = await sql<{ class: string; devices: Record<string, string> }[]>`
        SELECT class, devices FROM unit WHERE id = 'DT-990'`
      expect(u?.class).toBe('dump_truck')
      expect(u?.devices.tablet).toBe('TAB-990')
      expect((await sql`SELECT 1 FROM conversation WHERE id = 'unit:DT-990'`).length).toBe(1)
      expect(await fail(service.createUnit(UNIT, ACTOR))).toMatchObject({
        status: 409,
        code: 'MASTER_EXISTS',
      })
      const { id: _id, ...rest } = UNIT
      await service.updateUnit('DT-990', { ...rest, year: 2025, isActive: false }, ACTOR)
      const [v] = await sql<
        { year: number; isActive: boolean }[]
      >`SELECT year, is_active FROM unit WHERE id = 'DT-990'`
      expect(v).toEqual({ year: 2025, isActive: false })
      await service.removeUnit('DT-990', ACTOR)
      expect((await sql`SELECT 1 FROM unit WHERE id = 'DT-990'`).length).toBe(0)
      const audit = await sql<{ action: string }[]>`
        SELECT action FROM audit_log WHERE entity = 'unit' AND entity_id = 'DT-990' AND ts = now() ORDER BY id`
      expect(audit.map((a) => a.action)).toEqual(['unit_create', 'unit_update', 'unit_delete'])
      // worker dikabari tiap simpan (#24)
      expect(ops.filter((e) => e.type === 'units_changed' && e.unitId === 'DT-990')).toHaveLength(3)
    })
  })

  it('unit dan operator: form basi (updatedAt beda) 409 MASTER_STALE, versi cocok tersimpan (#21)', async () => {
    await open(async (sql) => {
      const [u] = await sql<{ updatedAt: Date }[]>`SELECT updated_at FROM unit WHERE id = 'DT-101'`
      const [o] = await sql<{ updatedAt: Date }[]>`SELECT updated_at FROM operator WHERE id = 'OPR-1001'`
      if (!u || !o) throw new Error('seed tanpa DT-101 / OPR-1001')
      const stale = new Date(u.updatedAt.getTime() - 60_000).toISOString()
      const { id: _id, tablet: _t, ...rest } = UNIT
      const unit = { ...rest, tablet: null, modelId: 'HD785-7' }
      expect(
        await fail(service.updateUnit('DT-101', { ...unit, expectUpdatedAt: stale }, ACTOR)),
      ).toMatchObject({ status: 409, code: 'MASTER_STALE' })
      await service.updateUnit('DT-101', { ...unit, expectUpdatedAt: u.updatedAt.toISOString() }, ACTOR)
      const { id: _oid, ...op } = OPERATOR
      expect(
        await fail(service.updateOperator('OPR-1001', { ...op, pin: null, expectUpdatedAt: stale }, ACTOR)),
      ).toMatchObject({ status: 409, code: 'MASTER_STALE' })
      // tanpa versi (klien lama): tetap bisa simpan
      await service.updateOperator('OPR-1001', { ...op, pin: null }, ACTOR)
    })
  })

  it('unit: model tidak dikenal 400, unit bawaan tidak bisa dihapus, alat muat fleet aktif tidak bisa nonaktif', async () => {
    await open(async () => {
      expect(await fail(service.createUnit({ ...UNIT, modelId: 'NOPE' }, ACTOR))).toMatchObject({
        status: 400,
        code: 'MASTER_MODEL_UNKNOWN',
      })
      expect(await fail(service.removeUnit('DT-101', ACTOR))).toMatchObject({
        status: 409,
        code: 'MASTER_BUILT_IN',
      })
      const { id: _id, ...rest } = UNIT
      const e = await fail(
        service.updateUnit('EX-01', { ...rest, modelId: 'PC2000-8', isActive: false }, ACTOR),
      )
      expect(e).toMatchObject({ status: 409, code: 'UNIT_LOADER_ACTIVE' })
    })
  })

  it('unit baru dengan riwayat chat: hapus ditolak 409, bukan 500', async () => {
    await open(async (sql) => {
      await service.createUnit(UNIT, ACTOR)
      await sql`
        INSERT INTO message (conversation_id, sender_kind, body) VALUES ('unit:DT-990', 'dispatcher', 'Tes C2b')`
      expect(await fail(service.removeUnit('DT-990', ACTOR))).toMatchObject({
        status: 409,
        code: 'MASTER_IN_USE',
      })
      expect((await sql`SELECT 1 FROM unit WHERE id = 'DT-990'`).length).toBe(1)
    })
  })

  it('operator: PIN di-hash, sim_profile tidak disentuh, PIN kosong saat ubah = PIN lama', async () => {
    await open(async (sql) => {
      await service.createOperator({ ...OPERATOR, pin: '4321' }, ACTOR)
      const [o] = await sql<{ pinHash: string; simper: { permits: string[] }; simProfile: unknown }[]>`
        SELECT pin_hash, simper, sim_profile FROM operator WHERE id = 'OPR-9901'`
      expect(o?.pinHash).toMatch(/^\$2/)
      expect(o?.simper.permits).toEqual(['HD785', 'PC2000'])
      expect(o?.simProfile).toBeNull()
      const { id: _id, ...rest } = OPERATOR
      await service.updateOperator('OPR-9901', { ...rest, name: 'Tes C2b ubah', pin: null }, ACTOR)
      const [p] = await sql<{ pinHash: string; fullName: string }[]>`
        SELECT pin_hash, full_name FROM operator WHERE id = 'OPR-9901'`
      expect(p).toEqual({ pinHash: o?.pinHash, fullName: 'Tes C2b ubah' })
      const [a] = await sql<{ data: Record<string, unknown> }[]>`
        SELECT data FROM audit_log WHERE entity = 'operator' AND entity_id = 'OPR-9901' AND action = 'operator_create'`
      expect(a?.data).not.toHaveProperty('pin')
      await service.removeOperator('OPR-9901', ACTOR)
      expect((await sql`SELECT 1 FROM operator WHERE id = 'OPR-9901'`).length).toBe(0)
      expect(await fail(service.removeOperator('OPR-1001', ACTOR))).toMatchObject({ code: 'MASTER_BUILT_IN' })
    })
  })

  it('kode delay: tambah, nonaktif tidak tampil di tablet, bawaan tidak bisa dihapus, yang terpakai 409', async () => {
    await open(async (sql) => {
      await service.createDelayCode(
        { code: 'S99', category: 'standby', name: 'Tes C2b', pinned: false, isActive: true },
        ACTOR,
      )
      await service.updateDelayCode(
        'S99',
        { category: 'standby', name: 'Tes C2b', pinned: false, isActive: false },
        ACTOR,
      )
      const active = await sql`SELECT 1 FROM delay_code WHERE code = 'S99' AND is_active`
      expect(active.length).toBe(0)
      expect(await fail(service.removeDelayCode('S01', ACTOR))).toMatchObject({ code: 'MASTER_BUILT_IN' })
      await sql`
        INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, source, shift_date, shift_code)
        VALUES ('DT-101', 'standby', 'S99', now() - interval '2 hour', now() - interval '1 hour', 'dispatcher',
                current_date, 'DS')`
      expect(await fail(service.removeDelayCode('S99', ACTOR))).toMatchObject({
        status: 409,
        code: 'MASTER_IN_USE',
      })
    })
  })

  it('pesan cepat: dari tabel, nonaktif hilang dari daftar, buatan sendiri bisa dihapus', async () => {
    await open(async (sql) => {
      const before = await service.quickMessagesByKind()
      expect(before.broadcast?.map((q) => q.code)).toContain('BC06')
      await service.createQuickMessage(
        { code: 'Q99', kind: 'operator_to_dispatcher', text: 'Tes C2b', sort: 99, isActive: true },
        ACTOR,
      )
      expect((await service.quickMessagesByKind()).operator_to_dispatcher?.at(-1)).toEqual({
        code: 'Q99',
        text: 'Tes C2b',
      })
      await service.updateQuickMessage(
        'BC06',
        { kind: 'broadcast', text: 'Kondisi aman.', sort: 6, isActive: false },
        ACTOR,
      )
      expect((await service.quickMessagesByKind()).broadcast?.map((q) => q.code)).not.toContain('BC06')
      expect(await fail(service.removeQuickMessage('BC06', ACTOR))).toMatchObject({ code: 'MASTER_BUILT_IN' })
      await service.removeQuickMessage('Q99', ACTOR)
      expect((await sql`SELECT 1 FROM quick_message WHERE code = 'Q99'`).length).toBe(0)
      expect(await fail(service.removeQuickMessage('Q98', ACTOR))).toMatchObject({ status: 404 })
    })
  })
})
