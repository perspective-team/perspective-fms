// Tes Setting fleet: simpan fleet + rute + perintah, pratinjau, ubah, hapus, dan penjaga excavator.
// Redis dan ops/sim di-mock; semua query ke DB lokal di dalam withFleetRollback (butuh `make infra && make seed`).
import { assignmentFor, createDb, type Db, nextFleetId } from '@fms/db'
import { asRootDb, dbReady, resetSeedFleetState, testDbUrl, withFleetRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveSnapshotJson } from '@/server/test-live'

vi.mock('server-only', () => ({}))

const live = liveSnapshotJson()
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (k: string) => (k === KEYS.liveSnapshot ? live : null)),
  hget: vi.fn(async () => '2026-11-05T02:00:00.000Z'),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const uiEvents: { type: string; data: Record<string, unknown> }[] = []
/** kabar "penugasan berubah" di kanal unit: satu-satunya yang sampai ke tablet truk itu */
const tabletReload: string[] = []
let redisDownFor = ''
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async (ev: { type: string; data: Record<string, unknown> }, unitId?: string) => {
    uiEvents.push(ev)
    if (unitId && ev.type === 'order_updated' && ev.data.kind === 'assignment') tabletReload.push(unitId)
    if (unitId && unitId === redisDownFor) throw new Error('redis putus')
  }),
}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return asRootDb(current)
  },
}))

const svc = await import('./fleets.service')
const { createOrder, setFleet } = await import('../dispatch/dispatch.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const NEW = {
  name: 'Fleet Uji',
  loadGeofenceId: 'GF-LZ-05',
  materialCode: 'COAL',
  dumpGeofenceId: 'GF-DZ-ROM',
  truckIds: ['DT-305', 'DT-306'],
  isActive: true,
}

beforeEach(() => {
  published.length = 0
  simSent.length = 0
  uiEvents.length = 0
  tabletReload.length = 0
  redisDownFor = ''
})

/** Kode fleet baru yang akan dibuat (F6 di DB seed bersih; e2e bisa meninggalkan fleet buatan nonaktif). */
let ID = 'F6'

async function open(sql: Db) {
  current = sql
  await resetSeedFleetState(sql)
  // batas dan perintah dari pemakaian aplikasi di DB yang sama
  await sql`DELETE FROM site_setting WHERE key = 'fleet_limit'`
  await sql`UPDATE dispatch_order SET status = 'cancelled' WHERE status IN ('sent', 'acknowledged', 'in_progress')`
  ID = await nextFleetId(sql)
  const [u] = await sql<{ id: string }[]>`SELECT id FROM app_user WHERE id = 'dispatcher'`
  if (!u) throw new Error('akun dispatcher belum di-seed')
  return u.id
}

async function counts(sql: Db) {
  const [r] = await sql<{ fleets: number; routes: number }[]>`
    SELECT (SELECT count(*)::int FROM fleet) AS fleets, (SELECT count(*)::int FROM route) AS routes`
  return r
}

/** Simulasikan perintah pindah fleet sudah diterima (assignment terbuka diganti). */
async function assign(sql: Db, unitId: string, fleetId: string | null) {
  const at = new Date('2026-11-05T02:00:00Z')
  await sql`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${unitId} AND ended_at IS NULL`
  await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, reason) VALUES (${unitId}, ${fleetId}, ${at}, 'uji')`
}

const setLimit = (sql: Db, maxTrucks: number) =>
  sql`INSERT INTO site_setting (key, value) VALUES ('fleet_limit', ${sql.json({ maxTrucks })})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`

/** Perintah pindah fleet yang belum berlaku, dari dispatcher lain. */
const incoming = (sql: Db, unitId: string, fleetId: string | null, kind = 'assign_fleet', status = 'sent') =>
  sql`INSERT INTO dispatch_order (unit_id, kind, fleet_id, status) VALUES (${unitId}, ${kind}, ${fleetId}, ${status})`

const orders = (sql: Db, unitIds: string[]) =>
  sql<{ unitId: string; kind: string; fleetId: string | null; target: Record<string, unknown> }[]>`
    SELECT unit_id, kind, fleet_id, target FROM dispatch_order
    WHERE unit_id = ANY(${unitIds}) AND status = 'sent' ORDER BY unit_id`

describe.skipIf(skip)('Setting fleet (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('batas hauler dari Pengaturan: fleet baru, import, dan aktivasi ditolak di atas batas', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      expect((await svc.fleetSetting()).maxTrucks).toBe(60)
      await setLimit(sql, 1)
      expect((await svc.fleetSetting()).maxTrucks).toBe(1)
      const before = await counts(sql)
      const message = 'Satu fleet maksimal 1 hauler.'
      await expect(svc.createFleet(NEW, actor)).rejects.toMatchObject({ status: 400, message })
      await expect(svc.importFleets([{ ...NEW, n: 2 }], actor)).rejects.toMatchObject({
        code: 'FLEET_IMPORT_INVALID',
        message: expect.stringContaining(message),
      })
      await expect(setFleet('F5', true, actor, NEW.truckIds)).rejects.toMatchObject({
        code: 'FLEET_LIMIT',
        message,
      })
      expect(await counts(sql)).toEqual(before)
      const [f5] = await sql<{ isActive: boolean }[]>`SELECT is_active FROM fleet WHERE id = 'F5'`
      expect(f5?.isActive).toBe(false)
      expect(published).toHaveLength(0)
      // F1 berisi lebih dari 1 truk: nama tetap bisa diganti tanpa mengeluarkan truk
      await expect(
        svc.updateFleet('F1', { name: 'Fleet Satu', confirmRouteChange: false }, actor),
      ).resolves.toMatchObject({
        orders: [],
      })
    })
  })

  it('aktivasi: truk di fleet, truk yang sedang menuju ke sana, dan yang diminta dihitung bersama, masing-masing sekali', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await setLimit(sql, 3)
      await assign(sql, 'DT-305', 'F5')
      await incoming(sql, 'DT-305', 'F5')
      await incoming(sql, 'DT-306', 'F5', 'next_load', 'in_progress')
      // sudah diterima = sudah jadi assignment, barisnya tidak dihitung lagi
      await incoming(sql, 'DT-103', 'F5', 'assign_fleet', 'in_progress')
      await expect(setFleet('F5', true, actor, ['DT-101', 'DT-102'])).rejects.toMatchObject({
        status: 400,
        code: 'FLEET_LIMIT',
        message: 'Satu fleet maksimal 3 hauler, termasuk 1 truk yang sedang menuju fleet ini.',
      })
      expect(published).toHaveLength(0)
      await expect(setFleet('F5', true, actor, ['DT-101'])).resolves.toMatchObject({ skipped: [] })
      // penuh: aktivasi kedua ditolak, pindah satu truk tetap boleh
      await expect(setFleet('F5', true, actor, ['DT-102'])).rejects.toMatchObject({ code: 'FLEET_LIMIT' })
      await expect(
        createOrder({ unitId: 'DT-102', kind: 'assign_fleet', fleetId: 'F5' }, actor),
      ).resolves.toMatchObject({ unitId: 'DT-102' })
    })
  })

  it('editor: truk yang sedang menuju fleet dihitung, yang sedang keluar tidak', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const here = (await svc.fleetSetting()).fleets.find((f) => f.id === 'F1')?.truckIds ?? []
      await setLimit(sql, here.length + 1)
      await incoming(sql, 'DT-201', 'F1')
      const add = () =>
        svc.updateFleet('F1', { truckIds: [...here, 'DT-204'], confirmRouteChange: false }, actor)
      expect((await svc.fleetSetting()).moves).toEqual([{ unitId: 'DT-201', fleetId: 'F1' }])
      await expect(add()).rejects.toMatchObject({
        status: 400,
        message: `Satu fleet maksimal ${here.length + 1} hauler, termasuk 1 truk yang sedang menuju fleet ini.`,
      })
      await incoming(sql, here[0] as string, null)
      await expect(add()).resolves.toMatchObject({ skipped: [], orders: [{ unitId: 'DT-204' }] })
    })
  })

  it('editor: tukar truk di fleet yang penuh, tidak ada yang dilewati', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const here = (await svc.fleetSetting()).fleets.find((f) => f.id === 'F1')?.truckIds ?? []
      await setLimit(sql, here.length)
      const res = await svc.updateFleet(
        'F1',
        { truckIds: [...here.slice(1), 'DT-204'], confirmRouteChange: false },
        actor,
      )
      expect(res.skipped).toEqual([])
      expect(res.orders.map((o) => o.unitId).sort()).toEqual([here[0], 'DT-204'].sort())
    })
  })

  it('dispatcher lain mengisi fleet sesudah cek awal: truk yang melebihi batas dilewati, fleet dikunci', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await setLimit(sql, 2)
      redisMock.get.mockImplementationOnce(async () => {
        await incoming(sql, 'DT-101', 'F5')
        return live
      })
      const res = await setFleet('F5', true, actor, NEW.truckIds)
      expect(res.orders.map((o) => o.unitId)).toEqual(['DT-305'])
      expect(res.skipped).toEqual([
        { unitId: 'DT-306', reason: expect.stringContaining('maksimal 2 hauler') },
      ])
      const other = createDb(testDbUrl(), { max: 1 })
      try {
        const [r] = await other<{ free: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext('fleet-limit:F5')) AS free`
        expect(r?.free).toBe(false)
      } finally {
        await other.end({ timeout: 5 })
      }
    })
  })

  it('fleet baru: fleet, dua rute, percakapan, audit, pengumuman, perintah truk', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const res = await svc.createFleet(NEW, actor)
      expect(res.id).toBe(ID)
      expect(res.skipped).toEqual([])
      const routes = await sql<{ id: string; fromNode: string; toNode: string; t: string }[]>`
        SELECT id, from_node, to_node, GeometryType(geom) AS t FROM route WHERE fleet_id = ${ID} ORDER BY id`
      expect(routes).toEqual([
        { id: `R-${ID}-HAUL`, fromNode: 'LP05', toNode: 'ROM', t: 'LINESTRING' },
        { id: `R-${ID}-RETURN`, fromNode: 'ROM', toNode: 'LP05', t: 'LINESTRING' },
      ])
      const [conv] = await sql`SELECT id FROM conversation WHERE id = ${`broadcast:${ID}`}`
      expect(conv).toBeDefined()
      const [audit] = await sql`SELECT id FROM audit_log WHERE action = 'fleet_create' AND entity_id = ${ID}`
      expect(audit).toBeDefined()
      expect(published.some((e) => e.type === 'fleet_changed')).toBe(true)
      expect(simSent.some((c) => c.cmd === 'fleets_changed')).toBe(true)
      expect(uiEvents.some((e) => e.type === 'site_changed' && e.data.kind === 'fleets')).toBe(true)
      const o = await orders(sql, ['DT-305', 'DT-306'])
      expect(o.map((x) => [x.unitId, x.kind, x.fleetId])).toEqual([
        ['DT-305', 'assign_fleet', ID],
        ['DT-306', 'assign_fleet', ID],
      ])
    })
  })

  it('error tak terduga saat kirim perintah satu truk: truk itu masuk skipped, truk lain tetap dapat perintah', async () => {
    const { sendSim } = await import('@/server/ops')
    const push = async (c: SimCommand) => {
      simSent.push(c)
    }
    vi.mocked(sendSim).mockImplementation(async (c: SimCommand) => {
      if (c.cmd === 'order' && c.unitId === 'DT-305') throw new Error('redis putus')
      await push(c)
    })
    try {
      await withFleetRollback(async (sql) => {
        const actor = await open(sql)
        const res = await svc.createFleet(NEW, actor)
        expect(res.skipped).toEqual([{ unitId: 'DT-305', reason: expect.any(String) }])
        expect(res.orders.map((o) => o.unitId)).toEqual(['DT-306'])
      })
    } finally {
      vi.mocked(sendSim).mockImplementation(push)
    }
  })

  it('pratinjau: rute otomatis dan model truk', async () => {
    await withFleetRollback(async (sql) => {
      await open(sql)
      const p = await svc.previewFleet({
        loadGeofenceId: 'GF-LZ-05',
        materialCode: 'COAL',
        dumpGeofenceId: 'GF-DZ-ROM',
        truckIds: ['DT-305', 'DT-306'],
      })
      expect(p.base.haulKm).toBeCloseTo(3.59, 2)
      expect(p.truckModel).toBe('FMX440-8x4')
      expect(p.routeChanged).toBe(true)
      expect(p.plan.trucks).toBe(2)
      expect(p.haul.geometry.coordinates.length).toBeGreaterThan(1)
    })
  })

  it('ubah truk saja: rute dan kalibrasi tetap, truk dilepas', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await svc.createFleet(NEW, actor)
      await assign(sql, 'DT-305', ID)
      await assign(sql, 'DT-306', ID)
      const [before] =
        await sql`SELECT f.calibration, r.edges FROM fleet f JOIN route r ON r.id = f.haul_route_id WHERE f.id = ${ID}`
      simSent.length = 0
      await svc.updateFleet(ID, { truckIds: ['DT-305'], confirmRouteChange: false }, actor)
      const [after] =
        await sql`SELECT f.calibration, r.edges FROM fleet f JOIN route r ON r.id = f.haul_route_id WHERE f.id = ${ID}`
      expect(after).toEqual(before)
      const o = await orders(sql, ['DT-305', 'DT-306'])
      expect(o.filter((x) => x.unitId === 'DT-306').map((x) => [x.kind, x.fleetId])).toEqual([
        ['assign_fleet', null],
      ])
      expect(o.some((x) => x.target.refresh === true)).toBe(false)
    })
  })

  it('ubah titik buang fleet aktif bertruk: konfirmasi dulu, lalu rute baru + perintah penyegaran', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await expect(
        svc.updateFleet('F2', { dumpGeofenceId: 'GF-DZ-T2', confirmRouteChange: false }, actor),
      ).rejects.toMatchObject({ status: 409, code: 'FLEET_ROUTE_CONFIRM' })
      await svc.updateFleet('F2', { dumpGeofenceId: 'GF-DZ-T2', confirmRouteChange: true }, actor)
      const [haul] = await sql<{ toNode: string }[]>`SELECT to_node FROM route WHERE id = 'R-F2-HAUL'`
      expect(haul?.toNode).toBe('DP_T2')
      const [f2] = await sql<
        { calibration: { haul_km: number } }[]
      >`SELECT calibration FROM fleet WHERE id = 'F2'`
      expect(f2?.calibration.haul_km).not.toBe(2.34)
      const ids = Array.from({ length: 9 }, (_, i) => `DT-20${i + 1}`)
      const o = await orders(sql, ids)
      expect(o).toHaveLength(9)
      expect(o.every((x) => x.target.refresh === true && x.fleetId === 'F2')).toBe(true)
    })
  })

  it('rute berubah: truk yang masih punya perintah terbuka dilewati, perintahnya tidak batal', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const waiting = [
        ['DT-201', 'next_load', 'F1', 'in_progress'],
        ['DT-202', 'assign_fleet', 'F1', 'sent'],
        ['DT-203', 'assign_fleet', null, 'sent'],
        ['DT-204', 'go_to_workshop', null, 'sent'],
        ['DT-205', 'refuel', null, 'sent'],
        ['DT-206', 'next_dump', null, 'in_progress'],
      ] as const
      for (const [unit, kind, fleet, status] of waiting) await incoming(sql, unit, fleet, kind, status)
      // sudah diterima dan tidak menunggu: tetap dapat penyegaran
      await incoming(sql, 'DT-207', null, 'refuel', 'in_progress')
      const patch = { dumpGeofenceId: 'GF-DZ-T2' }
      await expect(
        svc.updateFleet('F2', { ...patch, confirmRouteChange: false }, actor),
      ).rejects.toMatchObject({
        code: 'FLEET_ROUTE_CONFIRM',
        message: expect.stringContaining('dan sampai 9 truk menerima'),
      })
      redisDownFor = 'DT-206' // kabar yang gagal tidak membuat truknya dilaporkan gagal
      const res = await svc.updateFleet('F2', { ...patch, confirmRouteChange: true }, actor)
      expect(res.orders.map((o) => o.unitId).sort()).toEqual(['DT-207', 'DT-208', 'DT-209'])
      expect(tabletReload).toEqual(waiting.map(([unit]) => unit))
      expect(res.skipped).toEqual([])
      const kept = await sql<{ unitId: string; kind: string; fleetId: string | null; status: string }[]>`
        SELECT unit_id, kind, fleet_id, status FROM dispatch_order
        WHERE unit_id BETWEEN 'DT-201' AND 'DT-206' AND status IN ('sent', 'in_progress') ORDER BY unit_id`
      expect(kept.map((o) => [o.unitId, o.kind, o.fleetId, o.status])).toEqual(waiting)
      // muatan terakhir di fleet ini: yang dimuat ulang tablet sudah berisi titik buang baru, simulator juga
      expect((await assignmentFor(sql, 'DT-201')).dump?.id).toBe('GF-DZ-T2')
      expect(simSent).toContainEqual({ cmd: 'fleets_changed' })
    })
  })

  it('penyegaran tidak menarik kembali truk yang baru saja pindah fleet', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await assign(sql, 'DT-201', 'F1')
      const refresh = (unitId: string) =>
        createOrder({ unitId, kind: 'assign_fleet', fleetId: 'F2' }, actor, { refresh: true, limited: true })
      expect(await refresh('DT-201')).toBeNull()
      expect(await refresh('DT-202')).toMatchObject({ unitId: 'DT-202', fleetId: 'F2' })
    })
  })

  it('penyegaran tidak mengakhiri Dumping langsung yang sedang berjalan, tapi yang basi tidak menahan', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      for (const unit of ['DT-201', 'DT-202']) await incoming(sql, unit, null, 'dump_now', 'in_progress')
      await sql`UPDATE fleet_assignment SET dump_geofence_id = 'GF-DZ-T1' WHERE unit_id = 'DT-201' AND ended_at IS NULL`
      const res = await svc.updateFleet('F2', { dumpGeofenceId: 'GF-DZ-T2', confirmRouteChange: true }, actor)
      expect(res.orders).toHaveLength(8)
      expect(res.orders.map((o) => o.unitId)).not.toContain('DT-201')
      expect(res.skipped).toEqual([])
      expect(tabletReload).toEqual(['DT-201'])
    })
  })

  it('truk pindah fleet selama rute disimpan: tidak dilaporkan "fleet penuh"', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await setLimit(sql, 1)
      // bacaan status kedua = perintah pertama (DT-201), sesudah isi fleet dimuat
      redisMock.get
        .mockImplementationOnce(async () => live)
        .mockImplementationOnce(async () => {
          await assign(sql, 'DT-201', 'F1')
          return live
        })
      const res = await svc.updateFleet('F2', { dumpGeofenceId: 'GF-DZ-T2', confirmRouteChange: true }, actor)
      expect(res.skipped).toEqual([])
      expect(res.orders).toHaveLength(8)
      expect(tabletReload).toEqual(['DT-201'])
    })
  })

  it('truk menerima perintah pindah di antara dua bacaan: tetap terhitung', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await setLimit(sql, 1)
      await incoming(sql, 'DT-101', 'F5')
      let reads = 0
      // worker menyimpan penerimaan tepat sebelum bacaan kedua
      current = new Proxy(sql, {
        apply(target, self, args: unknown[]) {
          const text = Array.isArray(args[0]) ? args[0].join('?') : ''
          if (!/FROM fleet_assignment WHERE fleet_id|IN \('assign_fleet', 'load_now'/.test(text))
            return Reflect.apply(target, self, args)
          if (++reads === 2) {
            void sql`UPDATE dispatch_order SET status = 'in_progress' WHERE unit_id = 'DT-101' AND status = 'sent'`.execute()
            void sql`UPDATE fleet_assignment SET fleet_id = 'F5' WHERE unit_id = 'DT-101' AND ended_at IS NULL`.execute()
          }
          return Reflect.apply(target, self, args).execute() // kirim sekarang, urutannya tetap
        },
      })
      await expect(setFleet('F5', true, actor, ['DT-305'])).rejects.toMatchObject({ code: 'FLEET_LIMIT' })
      expect(reads).toBe(2)
    })
  })

  it('front dipakai fleet aktif lain ditolak, juga saat mengaktifkan fleet lama', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await expect(
        svc.createFleet(
          {
            ...NEW,
            loadGeofenceId: 'GF-LZ-02',
            materialCode: 'OB',
            dumpGeofenceId: 'GF-DZ-B1',
            truckIds: [],
          },
          actor,
        ),
      ).rejects.toMatchObject({
        status: 400,
        code: 'FLEET_INVALID',
        message: expect.stringContaining('Fleet EX-02'),
      })
      await svc.createFleet({ ...NEW, truckIds: [] }, actor)
      await expect(setFleet('F5', true, actor)).rejects.toMatchObject({
        status: 409,
        code: 'FLEET_FRONT_IN_USE',
      })
      const [f5] = await sql<{ isActive: boolean }[]>`SELECT is_active FROM fleet WHERE id = 'F5'`
      expect(f5?.isActive).toBe(false)
    })
  })

  it('titik buang tidak terhubung ke jalan: 422 tanpa menulis apa pun', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await sql`INSERT INTO road_node (id, kind, name, geom) VALUES ('ZZ01', 'dump_point', 'Pulau', ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326))`
      await sql`
        INSERT INTO geofence (id, name, type, material_code, node_id, geom)
        VALUES ('GF-DZ-ZZ', 'Pulau', 'dumping', 'COAL', 'ZZ01',
                ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(116.81, -0.649), 4326)::geography, 40)::geometry))`
      const before = await counts(sql)
      await expect(svc.createFleet({ ...NEW, dumpGeofenceId: 'GF-DZ-ZZ' }, actor)).rejects.toMatchObject({
        status: 422,
        code: 'NO_ROUTE',
      })
      expect(await counts(sql)).toEqual(before)
    })
  })

  it('hapus: fleet terpakai dan fleet bawaan ditolak, fleet baru kosong terhapus', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      await expect(svc.deleteFleet('F1', actor)).rejects.toMatchObject({ status: 409, code: 'FLEET_IN_USE' })
      await expect(svc.deleteFleet('F5', actor)).rejects.toMatchObject({ status: 409, code: 'FLEET_IN_USE' })
      const { id } = await svc.createFleet({ ...NEW, truckIds: [], isActive: false }, actor)
      await svc.deleteFleet(id, actor)
      const [n] = await sql<{ f: number; r: number; c: number }[]>`
        SELECT (SELECT count(*)::int FROM fleet WHERE id = ${id}) AS f,
               (SELECT count(*)::int FROM route WHERE fleet_id = ${id}) AS r,
               (SELECT count(*)::int FROM conversation WHERE id = ${`broadcast:${id}`}) AS c`
      expect(n).toEqual({ f: 0, r: 0, c: 0 })
    })
  })

  it('import Excel: pratinjau per baris, satu transaksi, import ulang dilewati, baris salah menolak semua', async () => {
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Fleet')
    ws.addRow(['Nama fleet', 'Front loading', 'Material', 'Dumping point', 'Truk', 'Aktif'])
    ws.addRow(['Fleet Impor', 'gf-lz-05', 'COAL', 'GF-DZ-ROM', 'DT-305, DT-306', 'Ya'])
    ws.addRow(['Fleet EX-01', 'GF-LZ-01', 'COAL', 'GF-DZ-ROM', '', 'Ya'])
    ws.addRow(['Fleet Bentrok', 'Area Front EX-02', 'OB', 'GF-DZ-B1', '', 'Ya'])
    const file = (await wb.xlsx.writeBuffer()) as ArrayBuffer
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const p = await svc.previewFleetImport(file)
      expect(p.summary).toEqual({ new: 1, skip: 1, error: 1 })
      expect(p.rows.map((r) => [r.n, r.status])).toEqual([
        [2, 'new'],
        [3, 'skip'],
        [4, 'error'],
      ])
      expect(p.rows[2]?.errors[0]).toContain('Fleet EX-02')
      const before = await counts(sql)

      const row = p.rows[0] as (typeof p.rows)[number]
      const item = {
        n: row.n,
        name: row.name,
        loadGeofenceId: row.loadGeofenceId as string,
        materialCode: row.materialCode as string,
        dumpGeofenceId: row.dumpGeofenceId as string,
        truckIds: row.truckIds,
        isActive: row.isActive,
      }
      const bad = { ...item, n: 4, name: 'Fleet Bentrok', loadGeofenceId: 'GF-LZ-02', truckIds: [] }
      await expect(svc.importFleets([item, bad], actor)).rejects.toMatchObject({
        status: 400,
        code: 'FLEET_IMPORT_INVALID',
        message: expect.stringContaining('Baris 4'),
      })
      expect(await counts(sql)).toEqual(before)

      const r = await svc.importFleets([item], actor)
      expect(r.created).toEqual([{ id: ID, name: 'Fleet Impor' }])
      expect(r.orders.map((o) => o.unitId)).toEqual(['DT-305', 'DT-306'])
      const routes = await sql`SELECT id FROM route WHERE fleet_id = ${ID}`
      expect(routes).toHaveLength(2)
      const [audit] = await sql<{ data: { source: string } }[]>`
        SELECT data FROM audit_log WHERE action = 'fleet_create' AND entity_id = ${ID} ORDER BY id DESC LIMIT 1`
      expect(audit?.data.source).toBe('excel')

      const again = await svc.importFleets([item], actor)
      expect(again).toMatchObject({ created: [], existing: ['Fleet Impor'] })
      expect((await svc.previewFleetImport(file)).summary).toEqual({ new: 0, skip: 2, error: 1 })
    })
  }, 30_000)

  it('waktu muat front diubah: kalibrasi fleet dihitung ulang tanpa perintah ke truk', async () => {
    await withFleetRollback(async (sql) => {
      const actor = await open(sql)
      const [before] = await sql<{ calibration: { load_min: number; cycle_time_min_no_queue: number } }[]>`
        SELECT calibration FROM fleet WHERE id = 'F1'`
      await sql`UPDATE geofence SET props = props || '{"load_min": 5}'::jsonb WHERE id = 'GF-LZ-01'`
      await svc.updateFleet('F1', { confirmRouteChange: false }, actor)
      const [after] = await sql<{ calibration: { load_min: number; cycle_time_min_no_queue: number } }[]>`
        SELECT calibration FROM fleet WHERE id = 'F1'`
      expect(after?.calibration.load_min).toBe(5)
      expect(after?.calibration.cycle_time_min_no_queue).toBeCloseTo(
        (before?.calibration.cycle_time_min_no_queue ?? 0) - (before?.calibration.load_min ?? 0) + 5,
        0,
      )
      expect(await orders(sql, ['DT-101'])).toHaveLength(0)
    })
  })

  it('data editor: kartu fleet dan pilihan', async () => {
    await withFleetRollback(async (sql) => {
      await open(sql)
      const s = await svc.fleetSetting()
      expect(s.fleets[0]?.isActive).toBe(true)
      const f5 = s.fleets.find((f) => f.id === 'F5')
      expect(f5?.deleteBlock).toBe('seed')
      expect(s.fleets.find((f) => f.id === 'F2')?.truckIds).toHaveLength(9)
      expect(s.fronts.find((g) => g.id === 'GF-LZ-02')?.usedBy?.id).toBe('F2')
      expect(s.fronts.find((g) => g.id === 'GF-LZ-05')?.nodeId).toBe('LP05')
      expect(s.fronts.find((g) => g.id === 'GF-LZ-05')?.loadMin).toBe(4)
      expect(s.fronts.some((g) => g.id.startsWith('GF-DS'))).toBe(false)
      expect(s.trucks.find((t) => t.unitId === 'DT-305')?.payloads).toEqual({ COAL: 30 })
      expect(s.dumps.map((d) => d.id)).toContain('GF-DZ-ROM')
    })
  })
})
