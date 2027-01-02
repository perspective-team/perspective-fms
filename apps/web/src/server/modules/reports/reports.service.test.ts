// Ringkasan + BBM per material dari data material (bukan kode OB/COAL ditulis mati).
// DB lokal lewat withRollback (butuh `make migrate` + seed).
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { INITIAL_SCHEDULE, productionDayIn, shiftByDateIn } from '@fms/domain'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))
vi.mock('../../db', () => import('@/server/test-db-mock'))
const redisMock = { status: 'ready', hget: vi.fn(async () => null) }
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const { bindTx } = await import('@/server/test-db-mock')
const service = await import('./reports.service')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'

function periodOf(day: string) {
  const d = productionDayIn(INITIAL_SCHEDULE, day)
  return { preset: 'custom' as const, from: d.start, to: d.end, label: day }
}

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

async function insertCycle(sql: Db, unit: string, material: string, payload: number, minute: number) {
  const at = new Date(Date.parse(`${DAY}T01:00:00Z`) + minute * 60_000)
  await sql`
    INSERT INTO cycle (unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
    VALUES (${unit}, ${material}, ${DAY}, 'DS', ${at}, ${at}, ${payload}, 'valid')`
}

describe.skipIf(skip)('reports service per material', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB lokal belum siap: jalankan `make infra && make seed` dulu')
  })

  it('jam delay per unit per alasan: dipotong di batas periode, jumlahnya sama dengan jam per status', async () => {
    await open(async (sql) => {
      const p = periodOf(DAY)
      const at = (min: number) => new Date(p.from.getTime() + min * 60_000)
      const [a, b] = await sql<
        { code: string; name: string }[]
      >`SELECT code, name FROM delay_code ORDER BY code LIMIT 2`
      if (!a || !b) throw new Error('seed kosong')
      const log = (status: string, reason: string | null, from: number, to: number) => sql`
        INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, shift_date, shift_code, source)
        VALUES ('DT-103', ${status}, ${reason}, ${at(from)}, ${at(to)}, ${DAY}, 'DS', 'auto')`
      await log('delay', a.code, -30, 30) // 30 menit pertama milik hari sebelumnya
      await log('operating', null, 30, 60)
      await log('delay', a.code, 60, 90)
      await log('delay', b.code, 90, 105)
      await log('standby', null, 105, 225)
      const rows = (await service.idleByReason(p)).filter((r) => r.unitId === 'DT-103')
      expect(rows.map((r) => [r.status, r.reason, r.hours])).toEqual([
        ['delay', a.name, 1],
        ['delay', b.name, 0.25],
        ['standby', null, 2],
      ])
      const { statusSecondsByUnit } = await import('./reports.repository')
      const total = (await statusSecondsByUnit(p.from, p.to)).filter((r) => r.unitId === 'DT-103')
      expect(total.find((r) => r.status === 'delay')?.seconds).toBe(1.25 * 3600)
    })
  })

  it('overview per material', async () => {
    const r = await open(async (sql) => {
      await sql`
        INSERT INTO material (code, name, unit, kind, sort, color, is_active)
        VALUES ('KAPUR', 'Kapur', 'TON', 'product', 3, 'chart-3', false)`
      await insertCycle(sql, 'DT-101', 'OB', 100, 0)
      await insertCycle(sql, 'DT-102', 'OB', 100, 1)
      await insertCycle(sql, 'DT-301', 'COAL', 30, 2)
      await insertCycle(sql, 'DT-302', 'COAL', 30, 3)
      await insertCycle(sql, 'DT-303', 'KAPUR', 20, 4)
      await sql`
        INSERT INTO shift_target (shift_date, shift_code, material_code, target)
        VALUES (${DAY}, 'DS', 'OB', 12500), (${DAY}, 'DS', 'COAL', 2000)`
      return service.overview(periodOf(DAY))
    })
    expect(r.production.map((p) => p.materialCode)).toEqual(['OB', 'COAL', 'KAPUR'])
    expect(r.production[2]).toMatchObject({
      name: 'Kapur',
      kind: 'product',
      color: 'chart-3',
      actual: 20,
      target: 0,
      targetPerHour: null,
    })
    expect(r.production[0]).toMatchObject({
      name: 'Overburden',
      unit: 'BCM',
      kind: 'waste',
      actual: 200,
      ritase: 2,
    })
    expect(r.stripRatio).toBe(200 / 80)
    expect(Object.keys(r.fuelRatio)).toEqual(['OB', 'COAL', 'KAPUR'])
    expect(r.production[0]?.targetPerHour).toBe(12500 / 12)
  })

  it('laporan per fleet: actual per jam shift, plan dari kalibrasi, tabel per material', async () => {
    const ds = shiftByDateIn(INITIAL_SCHEDULE, DAY, 'DS')
    const r = await open(async (sql) => {
      const cyc = (unit: string, fleet: string, material: string, payload: number, minute: number) => {
        const at = new Date(ds.start.getTime() + minute * 60_000)
        return sql`
          INSERT INTO cycle (unit_id, fleet_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
          VALUES (${unit}, ${fleet}, ${material}, ${DAY}, 'DS', ${at}, ${at}, ${payload}, 'valid')`
      }
      await cyc('DT-101', 'F1', 'OB', 300, 10)
      await cyc('DT-102', 'F1', 'OB', 200, 70)
      await cyc('DT-301', 'F3', 'COAL', 40, 15)
      return service.fleetHourlyReport(
        { preset: 'custom', from: ds.start, to: ds.end, label: DAY },
        INITIAL_SCHEDULE,
      )
    })
    expect(r.slotLabels).toHaveLength(12)
    expect(r.slotLabels[0]).toBe('06-07')
    const ob = r.materials.find((m) => m.code === 'OB')
    const f1 = ob?.fleets.find((f) => f.fleetId === 'F1')
    expect(f1?.actual.slice(0, 3)).toEqual([300, 200, 0])
    expect(f1?.volume).toBe(500)
    expect(f1?.planPerHour).toBeGreaterThan(0)
    expect(f1?.frontName).toBe('Area Front EX-01')
    expect(r.materials.find((m) => m.code === 'COAL')?.fleets.map((f) => f.fleetId)).toContain('F3')
    expect(ob?.fleets.map((f) => f.fleetId)).not.toContain('F3')
  })

  it('fuel: nama dan satuan material per fleet', async () => {
    const r = await open(async (sql) => {
      const [d] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      return service.fuel(periodOf(d?.d ?? DAY))
    })
    expect(r.fleets.length).toBeGreaterThan(0)
    for (const f of r.fleets) {
      expect(f.materialName).not.toBe('')
      expect(['BCM', 'TON']).toContain(f.materialUnit)
    }
  })

  it('pareto: tiap batang punya kunci, jam per kunci sama dengan batangnya, EWH = jam operasi', async () => {
    const repo = await import('./reports.repository')
    const r = await open(async (sql) => {
      const [d] = await sql<
        { d: string }[]
      >`SELECT max(shift_date)::text AS d FROM cycle WHERE source = 'backfill'`
      const p = periodOf(d?.d ?? DAY)
      const o = await service.overview(p)
      const keyed = o.constraints.filter((c) => c.key)
      const hours = await Promise.all(keyed.map((c) => repo.problemHours(c.key as string, p.from, p.to)))
      const names = await Promise.all(keyed.map((c) => repo.problemName(c.key as string)))
      return { o, keyed, hours, names, ishoma: await repo.problemName('dc:S03') }
    })
    expect(r.keyed.length).toBeGreaterThan(0)
    r.keyed.forEach((c, i) => {
      expect(c.key).toMatch(/^(dc|bd):[A-Z0-9]+$/)
      expect(r.hours[i]).toBeCloseTo(c.hours, 6)
      expect(r.names[i]).toBeTruthy()
    })
    expect(r.ishoma).toBeNull() // ISHOMA bukan kendala
    const sumEwh = r.o.unitModels.reduce((a, u) => a + u.EWH, 0)
    expect(r.o.timeModel.EWH).toBeCloseTo(sumEwh, 3)
  })

  it('UA tidak menghitung standby di jam hujan, PA tetap (03-domain bagian 3)', async () => {
    const ds = shiftByDateIn(INITIAL_SCHEDULE, DAY, 'DS')
    const h = (n: number) => new Date(ds.start.getTime() + n * 3_600_000)
    const r = await open(async (sql) => {
      await sql`
        INSERT INTO unit_state_log (unit_id, status, reason_code, started_at, ended_at, shift_date, shift_code) VALUES
          ('DT-101', 'operating', NULL, ${h(0)}, ${h(2)}, ${DAY}, 'DS'),
          ('DT-101', 'standby', 'S01', ${h(2)}, ${h(4)}, ${DAY}, 'DS')`
      await sql`
        INSERT INTO weather_log (started_at, ended_at, condition) VALUES
          (${h(3)}, ${h(5)}, 'hujan_lebat'), (${h(5)}, ${h(6)}, 'cerah')`
      return {
        ...(await service.overview(periodOf(DAY))),
        stats: await service.breakdownStats(periodOf(DAY)),
      }
    })
    expect(r.rainS).toBe(2 * 3600)
    // W 2 jam, S 2 jam, 1 jam standby jatuh di jam hujan: UA = 2 / (2 + 2 - 1)
    expect(r.timeModel.UA).toBeCloseTo(2 / 3)
    expect(r.timeModel.PA).toBe(1)
    expect(r.unitModels.find((u) => u.unitId === 'DT-101')?.UA).toBeCloseTo(2 / 3)
    // tabel statistik breakdown + export "PA per unit" memakai angka yang sama dengan Ringkasan
    const row = r.stats.perUnit.find((u) => u.unitId === 'DT-101')
    expect(row?.ua).toBeCloseTo(2 / 3)
    expect(row?.ewhH).toBeCloseTo(2)
  })

  it('P2H & kesiapan kerja: sesi terakhir per operator per shift, terjadwal tanpa sesi ikut', async () => {
    const ds = shiftByDateIn(INITIAL_SCHEDULE, DAY, 'DS')
    const at = (min: number) => new Date(ds.start.getTime() + min * 60_000)
    const r = await open(async (sql) => {
      await sql`DELETE FROM operator_session WHERE shift_date = ${DAY}`
      const ins = async (op: string, unit: string, login: number, p2h: object | null, risks?: string[]) => {
        const [s] = await sql<{ id: number }[]>`
          INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, p2h, source)
          VALUES (${unit}, ${op}, ${DAY}, 'DS', ${at(login)}, ${p2h ? sql.json(p2h as never) : null}, 'tablet')
          RETURNING id`
        if (s && risks)
          await sql`
            INSERT INTO fit_check (session_id, operator_id, unit_id, slept_6h, on_medication, has_problem, ready,
                                   risks, submitted_at)
            VALUES (${s.id}, ${op}, ${unit}, ${!risks.includes('slept6h')}, false, false, true, ${risks},
                    ${at(login + 7)})`
        return s?.id ?? 0
      }
      // OPR-1001: sesi pertama gagal lalu pindah unit, sesi terakhir lolos dan fit
      await ins('OPR-1001', 'DT-105', 0, { failed: ['a01'], warnings: [] }, ['slept6h'])
      const last1001 = await ins(
        'OPR-1001',
        'DT-101',
        30,
        { failed: [], warnings: [], at: at(35).toISOString() },
        [],
      )
      await ins('OPR-1002', 'DT-102', 5, { failed: ['a02'], warnings: ['b01'] }, ['slept6h'])
      const count = async (crew: string) =>
        (
          await sql<{ n: number }[]>`
            SELECT count(*)::int AS n FROM unit_roster r
            JOIN unit u ON u.id = r.unit_id JOIN operator o ON o.id = r.operator_id
            WHERE r.crew = ${crew} AND u.is_active AND u.devices->>'tablet' IS NOT NULL AND o.is_active`
        )[0]?.n ?? 0
      return {
        rows: await service.p2h(periodOf(DAY)),
        a: await count('A'),
        b: await count('B'),
        last1001,
      }
    })
    expect(r.rows.find((x) => x.operatorId === 'OPR-1001' && x.shiftCode === 'DS')?.sessionId).toBe(
      r.last1001,
    )
    expect(r.rows.filter((x) => x.shiftCode === 'NS').every((x) => x.sessionId === null)).toBe(true)
    const dsRows = r.rows.filter((x) => x.shiftCode === 'DS')
    const nsRows = r.rows.filter((x) => x.shiftCode === 'NS')
    expect(dsRows).toHaveLength(r.a)
    expect(nsRows).toHaveLength(r.b)
    expect(nsRows.every((x) => x.p2h === null && x.fitRisks === null)).toBe(true)
    const op = (id: string) => dsRows.find((x) => x.operatorId === id)
    expect(op('OPR-1001')).toMatchObject({ shiftDate: DAY, unitId: 'DT-101', fitRisks: [] })
    expect(op('OPR-1001')?.p2h?.failed).toEqual([])
    expect(op('OPR-1001')?.fitAt?.toISOString()).toBe(at(37).toISOString())
    expect(op('OPR-1002')).toMatchObject({ unitId: 'DT-102', fitRisks: ['slept6h'] })
    expect(op('OPR-1002')?.p2h?.failed).toEqual(['a02'])
    expect(op('OPR-1002')?.loginAt?.toISOString()).toBe(at(5).toISOString())
    expect(dsRows.filter((x) => x.p2h === null)).toHaveLength(r.a - 2)
  })

  it('rincian P2H satu sesi: poin template + jawaban, form bugar, sesi tidak ada = 404', async () => {
    const r = await open(async (sql) => {
      const [t] = await sql<{ id: string }[]>`
        SELECT t.id FROM p2h_template t JOIN unit u ON u.class = ANY (t.unit_classes)
        WHERE u.id = 'DT-101' AND t.is_active ORDER BY t.sort, t.id LIMIT 1`
      const items = await sql<{ itemKey: string }[]>`
        SELECT item_key FROM p2h_item WHERE template_id = ${t?.id ?? ''} ORDER BY sort, item_key`
      const answers = Object.fromEntries(items.map((i, n) => [i.itemKey, n !== 0]))
      const first = items[0]?.itemKey ?? 'x'
      const [s] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, p2h, source)
        VALUES ('DT-101', 'OPR-1001', ${DAY}, 'DS', ${new Date(`${DAY}T00:00:00Z`)},
                ${sql.json({ templateId: t?.id, items: answers, reasons: { [first]: 'retak' }, hm: 100, at: `${DAY}T00:05:00Z` } as never)},
                'tablet')
        RETURNING id`
      await sql`
        INSERT INTO fit_check (session_id, operator_id, unit_id, slept_6h, on_medication, has_problem, ready, risks, submitted_at)
        VALUES (${s?.id ?? 0}, 'OPR-1001', 'DT-101', true, true, false, true, ${['medication']}, ${new Date(`${DAY}T00:08:00Z`)})`
      const d = await service.p2hSessionDetail(s?.id ?? 0)
      const missing = await service.p2hSessionDetail(-1).catch((e: { status?: number }) => e.status)
      return { d, n: items.length, first, missing }
    })
    expect(r.n).toBeGreaterThan(0)
    expect(r.d).toMatchObject({
      unitId: 'DT-101',
      shiftDate: DAY,
      source: 'tablet',
      p2h: { hm: 100, at: `${DAY}T00:05:00Z` },
      fit: { answers: { slept6h: true, medication: true, problem: false, ready: true } },
    })
    expect(r.d.p2h.template?.title).toBeTruthy()
    expect(r.d.p2h.items).toHaveLength(r.n)
    expect(r.d.p2h.items[0]).toMatchObject({ key: r.first, ok: false, reason: 'retak' })
    expect(r.d.p2h.items.every((i) => i.code !== null && i.section !== null)).toBe(true)
    expect(r.missing).toBe(404)
  })

  it('hauling internal/eksternal: produksi ikut fleet, waktu dan BBM truk dibagi jarak, plan per jam', async () => {
    const day = productionDayIn(INITIAL_SCHEDULE, DAY)
    const p = { preset: 'custom' as const, from: day.start, to: day.end, label: DAY }
    const r = await open(async (sql) => {
      await sql`UPDATE fleet SET haul_group = 'internal' WHERE id = 'F1'`
      await sql`UPDATE fleet SET haul_group = 'external' WHERE id = 'F3'`
      await sql`UPDATE unit SET haul_group = 'external' WHERE id = 'DT-103'`
      // truk tanpa ritase dan tanpa fleet ikut kelompok unitnya
      await sql`UPDATE fleet_assignment SET fleet_id = NULL WHERE unit_id = 'DT-103' AND ended_at IS NULL`
      const cyc = (fleet: string, payload: number, dist: number, minute: number) => {
        const at = new Date(day.start.getTime() + minute * 60_000)
        return sql`
          INSERT INTO cycle (unit_id, fleet_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload,
                             distance_loaded_m, status)
          VALUES ('DT-101', ${fleet}, 'COAL', ${DAY}, 'DS', ${at}, ${at}, ${payload}, ${dist}, 'valid')`
      }
      await cyc('F1', 40, 30_000, 10)
      await cyc('F3', 50, 10_000, 70)
      for (const [unit, status, h] of [
        ['DT-101', 'operating', 12],
        ['DT-103', 'standby', 24],
      ] as const)
        await sql`
          INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
          VALUES (${unit}, ${status}, ${day.start}, ${new Date(day.start.getTime() + h * 3_600_000)}, ${DAY}, 'DS')`
      await sql`
        INSERT INTO fuel_hourly (unit_id, hour_start, fuel_in_l, fuel_out_l, fuel_used_l, engine_s, idle_s, idle_fuel_l, working_s, distance_m)
        VALUES ('DT-101', ${day.start}, 200, 100, 100, 3600, 0, 0, 3600, 0)`
      await sql`
        INSERT INTO haul_plan (haul_group, month, production_ton, fuel_l, fuel_ratio, ewh_h)
        VALUES ('internal', '2020-03-01', 682000, 31000, 0.07, 310)`
      return {
        internal: await service.overview(p, 'internal'),
        external: await service.overview(p, 'external'),
        all: await service.overview(p, 'all'),
        prod: await service.production(p, 'internal'),
        fuel: await service.fuel(p, 'internal'),
        fuelAll: await service.fuel(p, 'all'),
        fleets: await service.fleetHourlyReport(p, INITIAL_SCHEDULE, 'internal'),
        cycles: await service.unitCycles('DT-101', p, 'external'),
        stats: await service.breakdownStats(p, 'internal'),
        // terakhir: fleet tanpa kelompok baru punya ritase di sini
        ungrouped: await cyc('F2', 60, 20_000, 130).then(() =>
          service.fleetHourlyReport(p, INITIAL_SCHEDULE, 'all'),
        ),
      }
    })
    const int = r.internal.haul?.groups[0]
    const ext = r.external.haul?.groups[0]
    expect(int).toMatchObject({ group: 'internal', ritase: 1, production: { actual: 40 }, tonKm: 1200 })
    expect(ext).toMatchObject({ group: 'external', ritase: 1, production: { actual: 50 }, tonKm: 500 })
    // 30 km internal, 10 km eksternal = 75% / 25%
    expect(int?.fuel.actual).toBeCloseTo(75, 4)
    expect(ext?.fuel.actual).toBeCloseTo(25, 4)
    expect(int?.fuelRatio.actual).toBeCloseTo(75 / 1200, 6)
    expect(int?.ewh.actual).toBeCloseTo(9, 4)
    expect(int?.units.running).toBeCloseTo((12 * 0.75) / 24, 6)
    expect(int?.units.standby).toBe(0)
    expect(ext?.units.standby).toBeCloseTo(1, 6)
    expect(int?.production.plan.full).toBeCloseTo(22_000, 3)
    expect(int?.fuelRatio.plan).toBeCloseTo(0.07, 6)
    expect(ext?.production.plan.full).toBeNull()
    const pts = r.internal.haul?.points ?? []
    expect(pts).toHaveLength(24)
    expect(pts[0]?.actual).toBe(40)
    expect(pts[0]?.plan).toBeCloseTo(1000, 3)
    expect(pts[6]?.plan).toBe(0)
    // tab lain tidak kecampur
    expect(r.internal.fleets.map((f) => f.fleetId)).toEqual(['F1'])
    expect(r.external.production.find((x) => x.materialCode === 'COAL')?.actual).toBe(50)
    expect(r.all.haul?.groups.map((g) => g.group)).toEqual(['internal', 'external'])
    expect(r.all.haul?.points[0]?.plan).toBeNull()
    // halaman lain memakai angka yang sama dengan Performance
    expect(r.prod.units).toMatchObject([{ unitId: 'DT-101', ritase: 1, volume: 40, workH: 9 }])
    expect(r.prod.daily).toMatchObject([{ day: DAY, volume: 40 }])
    expect(r.prod.daily[0]?.target).toBeCloseTo(22_000, 3)
    expect(r.fuel.units.map((u) => [u.unitId, u.usedL, u.rateLph])).toEqual([['DT-101', 75, 100]])
    expect(r.fuel.fleets).toMatchObject([{ fleetId: 'F1', liter: 75, tonKm: 1200, ratio: 75 / 1200 }])
    expect(r.fuel.fleets[0]?.target).toBeCloseTo(0.07, 6)
    expect(r.fuel.haul?.groups[0]?.fuelRatio.actual).toBeCloseTo(75 / 1200, 6)
    expect(r.fuelAll.fleets.map((f) => [f.fleetId, f.liter])).toEqual([
      ['F1', 75],
      ['F3', 25],
    ])
    // satu fleet aktif di kelompok ini: plan per jamnya = plan kelompok per jam kerja
    const fleets = r.fleets.materials.flatMap((m) => m.fleets)
    expect(fleets.map((f) => f.fleetId)).toEqual(['F1'])
    expect(fleets[0]?.planPerHour).toBeCloseTo(1000, 3)
    // Semua: fleet tanpa kelompok tetap ada, tanpa plan
    const all = r.ungrouped.materials.flatMap((m) => m.fleets)
    expect(all.map((f) => f.fleetId).sort()).toEqual(['F1', 'F2', 'F3'])
    expect(all.find((f) => f.fleetId === 'F2')).toMatchObject({ volume: 60, planPerHour: null })
    expect(r.cycles.map((c) => [c.fleetId, c.payload])).toEqual([['F3', 50]])
    expect(r.stats.perUnit.map((u) => u.unitId)).toEqual(['DT-101'])
  })

  it('site tanpa kelompok hauling: semua laporan tetap seperti biasa', async () => {
    const p = periodOf(DAY)
    const r = await open(async () => [
      (await service.overview(p, 'internal')).haul,
      (await service.production(p, 'internal')).haul,
      (await service.fuel(p, 'internal')).haul,
    ])
    expect(r).toEqual([null, null, null])
  })
})
