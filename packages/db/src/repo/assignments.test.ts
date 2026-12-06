// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua data uji di dalam withRollback.
// DB dev ikut dipakai demo (truk dipindah, F5 diaktifkan), jadi tiap tes menyiapkan sendiri state-nya.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../client'
import { dbReady, withRollback } from '../test-db'
import { acknowledgeAssignment, assignmentFor, openTruckSessions } from './assignments'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const OPR = 'OPR-1027'

/** Tutup penugasan terbuka unit lalu buka yang baru (`fleetId` null = tanpa fleet). */
async function assign(sql: Db, unitId: string, fleetId: string | null, startedAt = at('06:00')) {
  await sql`UPDATE fleet_assignment SET ended_at = ${startedAt} WHERE unit_id = ${unitId} AND ended_at IS NULL`
  await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at) VALUES (${unitId}, ${fleetId}, ${startedAt})`
}

/** Tutup sesi terbuka unit supaya tidak ada nama operator dari demo. */
async function closeSessions(sql: Db, unitId: string) {
  await sql`UPDATE operator_session SET logout_at = now() WHERE unit_id = ${unitId} AND logout_at IS NULL`
}

async function openSession(sql: Db, unitId: string, loginAt: Date, logoutAt: Date | null = null) {
  await sql`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at)
    VALUES (${unitId}, ${OPR}, ${DAY}, 'DS', ${loginAt}, ${logoutAt})`
}

async function operatorName(sql: Db): Promise<string> {
  const [r] = await sql<{ fullName: string }[]>`SELECT full_name FROM operator WHERE id = ${OPR}`
  if (!r) throw new Error(`operator ${OPR} tidak ada`)
  return r.fullName
}

async function openFleetTrucks(sql: Db, fleetId: string): Promise<string[]> {
  const rows = await sql<{ unitId: string }[]>`
    SELECT unit_id FROM fleet_assignment WHERE fleet_id = ${fleetId} AND ended_at IS NULL ORDER BY unit_id`
  return rows.map((r) => r.unitId)
}

describe.skipIf(skip)('repo penugasan (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('truk dengan fleet: alat muat, muat, buang, material, target ritase', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await closeSessions(sql, 'EX-01')
      await sql`UPDATE fleet SET is_active = true WHERE id = 'F1'`
      const a = await assignmentFor(sql, 'DT-103')
      expect(a).toMatchObject({
        kind: 'fleet',
        fleetId: 'F1',
        fleetName: 'Fleet EX-01',
        loader: { unitId: 'EX-01', operatorName: null },
        load: { id: 'GF-LZ-01' },
        dump: { id: 'GF-DZ-T1' },
        material: { code: 'OB', unit: 'BCM' },
        target: { ritase: 20 },
        assignedBy: null,
        assignedAt: at('06:00').toISOString(),
        acknowledgedAt: null,
      })
    })
  })

  it('titik buang khusus (Assign) menggantikan titik buang fleet, perintah next_dump menunggu ikut tampil', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await sql`UPDATE dispatch_order SET status = 'cancelled' WHERE unit_id = 'DT-103' AND status IN ('sent', 'in_progress')`
      expect(await assignmentFor(sql, 'DT-103')).toMatchObject({
        dump: { id: 'GF-DZ-T1' },
        dumpOverridden: false,
        pending: null,
      })
      await sql`UPDATE fleet_assignment SET dump_geofence_id = 'GF-DZ-B1' WHERE unit_id = 'DT-103' AND ended_at IS NULL`
      const [o] = await sql<{ id: number }[]>`
        INSERT INTO dispatch_order (unit_id, kind, fleet_id, target, status)
        VALUES ('DT-103', 'next_dump', 'F1', ${sql.json({ dumpGeofenceId: 'GF-DZ-T2', dumpName: 'Disposal T2' })}, 'in_progress')
        RETURNING id`
      const a = await assignmentFor(sql, 'DT-103')
      expect(a.dump?.id).toBe('GF-DZ-B1')
      expect(a.dumpOverridden).toBe(true)
      expect(a.pending).toEqual({
        id: o?.id,
        kind: 'next_dump',
        status: 'in_progress',
        dumpName: 'Disposal T2',
        loaderUnitId: null,
        fleetName: null,
      })
    })
  })

  it('nama operator alat muat dari sesi terbuka', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await closeSessions(sql, 'EX-01')
      await openSession(sql, 'EX-01', at('06:00'))
      const a = await assignmentFor(sql, 'DT-103')
      expect(a.loader).toEqual({ unitId: 'EX-01', operatorName: await operatorName(sql) })
    })
  })

  it('dari siapa: assigned_by + nama user', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await sql`UPDATE fleet_assignment SET assigned_by = 'dispatcher' WHERE unit_id = 'DT-103' AND ended_at IS NULL`
      const [u] = await sql<{ fullName: string }[]>`SELECT full_name FROM app_user WHERE id = 'dispatcher'`
      const a = await assignmentFor(sql, 'DT-103')
      expect(a.assignedBy).toEqual({ id: 'dispatcher', name: u?.fullName })
      expect(u?.fullName).toBeTruthy()
    })
  })

  it('alat muat fleet aktif: daftar truk dan target produksi', async () => {
    await withRollback(async (sql) => {
      await sql`UPDATE fleet SET is_active = true, updated_by = NULL WHERE id = 'F1'`
      await assign(sql, 'DT-103', 'F1')
      const a = await assignmentFor(sql, 'EX-01')
      expect(a).toMatchObject({
        kind: 'loader',
        fleetId: 'F1',
        fleetName: 'Fleet EX-01',
        loader: null,
        load: { id: 'GF-LZ-01' },
        dump: { id: 'GF-DZ-T1' },
        material: { code: 'OB', unit: 'BCM' },
        target: { production: 5710, unit: 'BCM' },
        assignedBy: null,
        assignedAt: null,
        acknowledgedAt: null,
      })
      expect(a.trucks).toEqual(await openFleetTrucks(sql, 'F1'))
      expect(a.trucks).toContain('DT-103')
    })
  })

  it('alat muat fleet nonaktif: none tapi fleet tetap disebut; aktif oleh dispatcher', async () => {
    await withRollback(async (sql) => {
      await sql`UPDATE fleet SET is_active = false, updated_by = NULL WHERE id = 'F5'`
      await sql`UPDATE fleet_assignment SET ended_at = now() WHERE fleet_id = 'F5' AND ended_at IS NULL`
      expect(await assignmentFor(sql, 'EX-05')).toMatchObject({
        kind: 'none',
        fleetId: 'F5',
        fleetName: 'Fleet EX-05',
        load: null,
        dump: null,
        material: null,
        target: null,
        assignedBy: null,
      })
      const x = at('07:30')
      await sql`UPDATE fleet SET is_active = true, updated_by = 'dispatcher', updated_at = ${x} WHERE id = 'F5'`
      const a = await assignmentFor(sql, 'EX-05')
      expect(a).toMatchObject({ kind: 'loader', fleetId: 'F5', trucks: [], assignedAt: x.toISOString() })
      expect(a.assignedBy?.id).toBe('dispatcher')
    })
  })

  it('unit support dan truk tanpa fleet', async () => {
    await withRollback(async (sql) => {
      expect(await assignmentFor(sql, 'GR-01')).toMatchObject({
        kind: 'support',
        task: 'Perawatan jalan',
        fleetId: null,
        load: null,
      })
      await assign(sql, 'DT-305', null)
      expect(await assignmentFor(sql, 'DT-305')).toMatchObject({ kind: 'none', fleetId: null, loader: null })
    })
  })

  it('acknowledgeAssignment idempoten per sesi', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await assign(sql, 'DT-305', null)
      const L = at('06:00')
      const T1 = at('06:10')
      const p = { unitId: 'DT-103', operatorId: OPR, sessionLoginAt: L }
      expect(await acknowledgeAssignment(sql, { ...p, at: T1 })).toEqual(T1)
      const [row] = await sql<{ acknowledgedBy: string }[]>`
        SELECT acknowledged_by FROM fleet_assignment WHERE unit_id = 'DT-103' AND ended_at IS NULL`
      expect(row?.acknowledgedBy).toBe(OPR)
      // ketukan kedua: jam terima tidak bergeser
      expect(await acknowledgeAssignment(sql, { ...p, at: at('06:11') })).toEqual(T1)
      // sesi baru setelah ack lama: diganti
      const L2 = at('18:00')
      const T3 = at('18:05')
      expect(await acknowledgeAssignment(sql, { ...p, sessionLoginAt: L2, at: T3 })).toEqual(T3)
      // tanpa fleet / bukan truk
      expect(await acknowledgeAssignment(sql, { ...p, unitId: 'DT-305', at: T1 })).toBeNull()
      expect(await acknowledgeAssignment(sql, { ...p, unitId: 'EX-01', at: T1 })).toBeNull()
    })
  })

  it('openTruckSessions: cuma sesi terbuka dump truck', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await closeSessions(sql, 'DT-103')
      await closeSessions(sql, 'DT-104')
      await closeSessions(sql, 'EX-01')
      await openSession(sql, 'DT-103', at('06:00'))
      await openSession(sql, 'DT-104', at('06:00'), at('07:00'))
      await openSession(sql, 'EX-01', at('06:00'))
      await sql`UPDATE fleet_assignment SET acknowledged_at = ${at('06:10')} WHERE unit_id = 'DT-103' AND ended_at IS NULL`
      const rows = await openTruckSessions(sql)
      const mine = rows.find((r) => r.unitId === 'DT-103')
      expect(mine).toEqual({
        unitId: 'DT-103',
        operatorName: await operatorName(sql),
        loginAt: at('06:00'),
        acknowledgedAt: at('06:10'),
      })
      expect(rows.some((r) => r.unitId === 'DT-104')).toBe(false)
      expect(rows.some((r) => r.unitId === 'EX-01')).toBe(false)
    })
  })

  it('openTruckSessions: sesi sim terbuka tidak dihitung (unit dijalankan simulator, tanpa lencana)', async () => {
    await withRollback(async (sql) => {
      await assign(sql, 'DT-103', 'F1')
      await closeSessions(sql, 'DT-103')
      await openSession(sql, 'DT-103', at('06:00'))
      await sql`UPDATE operator_session SET source = 'sim' WHERE unit_id = 'DT-103' AND logout_at IS NULL`
      const rows = await openTruckSessions(sql)
      expect(rows.some((r) => r.unitId === 'DT-103')).toBe(false)
    })
  })
})
