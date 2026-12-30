// Koreksi satu shift dan Tutup shift: nilai baru tersimpan, nilai lama di audit_log, shift tertutup menolak semuanya.
// DB lokal lewat withRollback, shift siang 2 Mar 2020 (06.00 sampai 18.00 WITA) supaya tidak ketemu data seed.
import type { Db } from '@fms/db'
import { asRootDb, dbReady, withRollback } from '@fms/db/test-db'
import ExcelJS from 'exceljs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let now = new Date('2020-03-02T12:00:00.000Z') // 20.00 WITA, shift siang sudah selesai
vi.mock('@/server/redis', () => ({
  redis: () => ({ get: vi.fn(async () => null), hget: vi.fn(async () => now.toISOString()) }),
}))
const publishOps = vi.fn(async (_e: { type: string }) => {})
vi.mock('@/server/ops', () => ({
  publishOps: (e: { type: string }) => publishOps(e),
  sendSim: vi.fn(async () => {}),
  publishUi: vi.fn(async () => {}),
}))
let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const { close, correct, overview, reopen, unitStates } = await import('./cutover.service')
const { correctionSchema } = await import('./cutover.schema')
const { exportCutover } = await import('./cutover-export')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const DT = 'DT-103'
const SHIFT = { shiftDate: '2020-03-02', shiftCode: 'DS' as const }
const base = { ...SHIFT, reason: 'dicek lewat radio' }
const at = (hhmm: string) => new Date(`2020-03-02T${hhmm}:00.000Z`)

describe.skipIf(skip)('Cutover shift (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })
  beforeEach(() => {
    now = new Date('2020-03-02T12:00:00.000Z')
    publishOps.mockClear()
  })

  const run = (fn: (sql: Db) => Promise<void>) =>
    withRollback(async (sql) => {
      current = asRootDb(sql)
      await fn(sql)
    })

  async function trip(sql: Db, over: { status?: string; at?: Date } = {}) {
    const t = over.at ?? at('02:00')
    const [r] = await sql<{ id: number }[]>`
      INSERT INTO cycle (unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status)
      VALUES (${DT}, (SELECT code FROM material ORDER BY code LIMIT 1), ${SHIFT.shiftDate}, 'DS', ${t}, ${t}, 40,
              ${over.status ?? 'valid'})
      RETURNING id`
    return Number(r?.id)
  }
  const audits = (sql: Db) =>
    sql<{ action: string; data: Record<string, unknown> }[]>`
      SELECT action, data FROM audit_log WHERE entity = 'shift' AND entity_id = '2020-03-02:DS' ORDER BY id`
  async function options(sql: Db) {
    const [r] = await sql<{ operatorId: string; materialCode: string; load: string; dump: string }[]>`
      SELECT (SELECT id FROM operator ORDER BY id LIMIT 1) AS operator_id,
             (SELECT code FROM material ORDER BY code LIMIT 1) AS material_code,
             (SELECT load_geofence_id FROM fleet ORDER BY id LIMIT 1) AS load,
             (SELECT id FROM geofence WHERE type = 'dumping' ORDER BY id LIMIT 1) AS dump`
    if (!r) throw new Error('seed kosong')
    return {
      operatorId: r.operatorId,
      materialCode: r.materialCode,
      loadGeofenceId: r.load,
      dumpGeofenceId: r.dump,
    }
  }

  it('ubah ritase: tersimpan, nilai lama tercatat dengan alasan, worker diminta hitung ulang', async () => {
    await run(async (sql) => {
      const id = await trip(sql)
      const to = await options(sql)
      await correct({ ...base, type: 'cycle_edit', id, payload: 55.5, ...to }, 'dispatcher')
      const { trips } = await overview(SHIFT)
      expect(trips).toMatchObject([{ id, payload: 55.5, status: 'manual', ...to }])
      expect(await audits(sql)).toMatchObject([
        {
          action: 'cutover_cycle_edit',
          data: { unitId: DT, reason: base.reason, from: { payload: 40 }, to: { payload: 55.5 } },
        },
      ])
      expect(publishOps).toHaveBeenCalledWith(expect.objectContaining({ type: 'cycles_corrected' }))
    })
  })

  it('alasan opsional: tidak dikirim atau dikosongkan tersimpan null', async () => {
    await run(async (sql) => {
      const id = await trip(sql)
      for (const [type, extra] of [
        ['cycle_void', {}],
        ['cycle_accept', { reason: '  ' }],
      ] as const)
        await correct(correctionSchema.parse({ ...SHIFT, ...extra, type, id }), 'dispatcher')
      expect((await audits(sql)).map((a) => a.data.reason)).toEqual([null, null])
    })
  })

  it('batalkan lalu hitung lagi; ritase batal tidak bisa dibatalkan dua kali', async () => {
    await run(async (sql) => {
      const id = await trip(sql)
      await correct({ ...base, type: 'cycle_void', id }, 'dispatcher')
      expect((await overview(SHIFT)).trips).toMatchObject([{ status: 'suspect', suspectReason: 'voided' }])
      await expect(correct({ ...base, type: 'cycle_void', id }, 'dispatcher')).rejects.toMatchObject({
        status: 409,
      })
      await correct({ ...base, type: 'cycle_accept', id }, 'dispatcher')
      expect((await overview(SHIFT)).trips).toMatchObject([{ status: 'manual', suspectReason: null }])
    })
  })

  it('tambah ritase: jam di luar shift dan ritase kembar ditolak', async () => {
    await run(async (sql) => {
      await trip(sql, { at: at('02:00') })
      const add = async (t: Date) =>
        correct(
          {
            ...base,
            type: 'cycle_add',
            unitId: DT,
            dumpEndAt: t.toISOString(),
            payload: 40,
            ...(await options(sql)),
          },
          'dispatcher',
        )
      await expect(add(at('10:00'))).rejects.toMatchObject({ status: 400 })
      await expect(add(at('02:01'))).rejects.toMatchObject({ status: 409 })
      await add(at('03:00'))
      expect((await overview(SHIFT)).trips).toHaveLength(2)
      const added = await sql`SELECT distance_loaded_m FROM cycle WHERE unit_id = ${DT} AND source = 'manual'`
      expect(added[0]?.distanceLoadedM).toBeGreaterThan(0)
    })
  })

  it('ritase dibatalkan: ringkasan operator alat muatnya ikut dihitung ulang', async () => {
    await run(async (sql) => {
      const { operatorId } = await options(sql)
      const loader = 'DT-104' // seed bka tanpa alat muat: satu unit dijadikan alat muat selama tes
      await sql`UPDATE unit SET role = 'loader' WHERE id = ${loader}`
      const id = await trip(sql)
      await sql`UPDATE cycle SET loader_unit_id = ${loader} WHERE id = ${id}`
      const [s] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, summary)
        VALUES (${loader},${operatorId}, ${SHIFT.shiftDate}, 'DS', ${at('01:00')}, ${at('09:00')},
                ${sql.json({ workSeconds: 8 * 3600, cycles: 1 })}) RETURNING id`
      const cycles = async () =>
        (await sql`SELECT (summary->>'cycles')::int AS n FROM operator_session WHERE id = ${s?.id ?? 0}`)[0]
          ?.n
      await correct({ ...base, type: 'cycle_void', id }, 'dispatcher')
      expect(await cycles()).toBe(0)
      await correct({ ...base, type: 'cycle_accept', id }, 'dispatcher')
      expect(await cycles()).toBe(1)
    })
  })

  it('tutup shift ditolak selama operator tablet shift itu belum keluar', async () => {
    await run(async (sql) => {
      const { operatorId } = await options(sql)
      const [s] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at)
        VALUES (${DT}, ${operatorId}, ${SHIFT.shiftDate}, 'DS', ${at('01:00')}) RETURNING id`
      await expect(close(SHIFT, 'dispatcher')).rejects.toThrow(/DT-103/)
      await sql`UPDATE operator_session SET logout_at = ${at('11:00')} WHERE id = ${s?.id ?? 0}`
      await expect(close(SHIFT, 'dispatcher')).resolves.toEqual({ closed: true })
    })
  })

  it('fuel: total shift jadi angka baru, shift tanpa catatan fuel juga bisa diisi', async () => {
    await run(async (sql) => {
      const liters = async () => (await overview(SHIFT)).units.find((u) => u.unitId === DT)?.fuelL
      await correct({ ...base, type: 'fuel', unitId: DT, liters: 300 }, 'dispatcher')
      expect(await liters()).toBeCloseTo(300)
      await sql`INSERT INTO fuel_hourly (unit_id, hour_start, fuel_used_l) VALUES (${DT}, ${at('05:00')}, 100)`
      await correct({ ...base, type: 'fuel', unitId: DT, liters: 200 }, 'dispatcher')
      expect(await liters()).toBeCloseTo(200)
    })
  })

  it('HM sesi: akhir di bawah awal ditolak, yang benar tersimpan dengan sumber control room', async () => {
    await run(async (sql) => {
      const { operatorId } = await options(sql)
      const [s] = await sql<{ id: number }[]>`
        INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, hm_login, hm_logout)
        VALUES (${DT}, ${operatorId}, ${SHIFT.shiftDate}, 'DS', ${at('01:00')}, ${at('09:00')}, 100, 108) RETURNING id`
      const id = Number(s?.id)
      const hm = (hmLogin: number, hmLogout: number) =>
        correct({ ...base, type: 'session_hm', id, hmLogin, hmLogout }, 'dispatcher')
      await expect(hm(100, 99)).rejects.toMatchObject({ status: 400 })
      await hm(100, 109.5)
      const [r] =
        await sql`SELECT hm_logout::float8 AS hm, hm_logout_source AS src FROM operator_session WHERE id = ${id}`
      expect(r).toEqual({ hm: 109.5, src: 'dispatcher' })
    })
  })

  it('status: rentang di tengah interval memecahnya jadi tiga, lama shift tetap sama', async () => {
    await run(async (sql) => {
      await sql`
        INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code)
        VALUES (${DT}, 'operating', ${at('01:00')}, ${at('05:00')}, ${SHIFT.shiftDate}, 'DS')`
      const [code] = await sql<{ code: string }[]>`
        SELECT code FROM delay_code WHERE category = 'standby' ORDER BY code LIMIT 1`
      const set = (from: Date, to: Date) =>
        correct(
          {
            ...base,
            type: 'status',
            unitId: DT,
            from: from.toISOString(),
            to: to.toISOString(),
            status: 'standby',
            reasonCode: code?.code ?? '',
          },
          'dispatcher',
        )
      await set(at('02:00'), at('03:00'))
      expect(
        (await unitStates(SHIFT, DT)).map((s) => [s.status, s.startedAt.toISOString().slice(11, 16)]),
      ).toEqual([
        ['operating', '03:00'],
        ['standby', '02:00'],
        ['operating', '01:00'],
      ])
      expect((await overview(SHIFT)).units.find((u) => u.unitId === DT)).toMatchObject({
        operatingS: 3 * 3600,
        idleS: 3600,
      })
      // sesudah 05:00Z tidak ada catatan
      await expect(set(at('06:00'), at('07:00'))).rejects.toMatchObject({ status: 409 })
    })
  })

  it('status lewat pergantian operator: jam tetap milik operator masing-masing', async () => {
    await run(async (sql) => {
      const ops = await sql<{ id: string }[]>`SELECT id FROM operator ORDER BY id LIMIT 2`
      const [a, b] = ops.map((o) => o.id)
      await sql`
        INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code, operator_id)
        VALUES (${DT}, 'operating', ${at('01:00')}, ${at('02:00')}, ${SHIFT.shiftDate}, 'DS', ${a ?? null}),
               (${DT}, 'operating', ${at('02:00')}, ${at('04:00')}, ${SHIFT.shiftDate}, 'DS', ${b ?? null})`
      await correct(
        {
          ...base,
          type: 'status',
          unitId: DT,
          from: at('01:30').toISOString(),
          to: at('03:00').toISOString(),
          status: 'breakdown',
          reasonCode: null,
        },
        'dispatcher',
      )
      const rows = await sql`
        SELECT operator_id AS op, extract(epoch FROM ended_at - started_at)::int / 60 AS min FROM unit_state_log
        WHERE unit_id = ${DT} AND shift_date = ${SHIFT.shiftDate} AND status = 'breakdown' ORDER BY started_at`
      expect([...rows]).toEqual([
        { op: a, min: 30 },
        { op: b, min: 60 },
      ])
    })
  })

  it('tutup shift: koreksi ditolak, cuma admin yang membuka lagi, sesudah itu bisa dikoreksi', async () => {
    await run(async (sql) => {
      const id = await trip(sql)
      const edit = () => correct({ ...base, type: 'cycle_void', id }, 'dispatcher')
      now = at('09:00') // shift masih jalan
      await expect(close(SHIFT, 'dispatcher')).rejects.toMatchObject({ status: 409 })
      now = at('12:00')
      await close(SHIFT, 'dispatcher')
      await expect(close(SHIFT, 'dispatcher')).rejects.toMatchObject({ status: 409 })
      await expect(edit()).rejects.toMatchObject({ status: 409 })
      const open = (role: 'dispatcher' | 'admin') => reopen({ ...base }, { userId: role, role })
      await expect(open('dispatcher')).rejects.toMatchObject({ status: 403 })
      await open('admin')
      await edit()
      expect((await audits(sql)).map((a) => a.action)).toEqual([
        'cutover_close',
        'cutover_reopen',
        'cutover_cycle_void',
      ])
    })
  })

  it('Excel: satu sheet per tab, angka sama dengan layar, koreksi dan status tutup ikut', async () => {
    await run(async (sql) => {
      const o = await options(sql)
      const id = await trip(sql)
      await trip(sql, { at: at('03:00') })
      await trip(sql, { at: at('04:00'), status: 'suspect' })
      await sql`INSERT INTO unit_state_log (unit_id, status, started_at, ended_at, shift_date, shift_code, source)
        VALUES (${DT}, 'standby', ${at('01:00')}, ${at('01:30')}, ${SHIFT.shiftDate}, 'DS', 'auto')`
      await correct({ ...base, type: 'cycle_edit', id, ...o, payload: 35.5 }, 'dispatcher')

      const read = async () => {
        const { file, filename } = await exportCutover(SHIFT)
        expect(filename).toBe('koreksi-shift-2020-03-02-DS.xlsx')
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(file as unknown as ArrayBuffer)
        return wb
      }
      /** baris data sebuah sheet, kunci = judul kolom */
      const rows = (wb: ExcelJS.Workbook, name: string) => {
        const ws = wb.getWorksheet(name)
        if (!ws) throw new Error(`sheet ${name} tidak ada`)
        const heads = (ws.getRow(4).values as string[]).slice(1)
        return (ws.getRows(5, Math.max(0, ws.rowCount - 4)) ?? []).map((r) =>
          Object.fromEntries(heads.map((h, i) => [h, r.getCell(i + 1).value])),
        )
      }
      const wb = await read()
      expect(wb.worksheets.map((w) => w.name)).toEqual([
        'Per unit',
        'Ritase per login',
        'Semua ritase',
        'Riwayat status',
        'Riwayat koreksi',
      ])
      expect(wb.worksheets[0]?.getCell(3, 1).value).toBe('Selesai, belum ditutup')
      const unit = rows(wb, 'Per unit').find((r) => r.Unit === DT)
      expect(unit).toMatchObject({ Ritase: 2, 'Tidak dihitung': 1, 'Standby dan delay (jam)': 0.5 })
      const volume = Object.entries(unit ?? {}).filter(([k]) => k.startsWith('Produksi ('))
      expect(volume.reduce((a, [, v]) => a + Number(v), 0)).toBe(75.5)
      expect(rows(wb, 'Ritase per login').reduce((a, r) => a + Number(r.Ritase), 0)).toBe(2)
      // terbaru di atas, jam buang dalam jam site (WITA)
      const trips = rows(wb, 'Semua ritase')
      expect(trips.map((r) => r['Status ritase'])).toEqual(['Perlu dicek', 'Dihitung', 'Dihitung, dikoreksi'])
      expect(trips[2]?.['Jam buang']).toEqual(new Date('2020-03-02T10:00:00.000Z'))
      expect(rows(wb, 'Riwayat status')).toMatchObject([{ Unit: DT, 'Lama (menit)': 30, Status: 'Standby' }])
      const [change] = rows(wb, 'Riwayat koreksi')
      expect(change).toMatchObject({ Unit: DT, Perubahan: 'Ubah ritase', Alasan: base.reason })
      expect(change?.Sebelum).toContain('Payload 40,0')
      expect(change?.Sesudah).toContain('Payload 35,5')
      expect(change?.Sesudah).not.toContain(o.operatorId) // nama, bukan id

      await close(SHIFT, 'dispatcher')
      expect((await read()).worksheets[0]?.getCell(3, 1).value).toMatch(/^Ditutup 2 Mar 2020 .* oleh /)
      await expect(exportCutover({ shiftDate: '2020-03-03', shiftCode: 'DS' })).rejects.toMatchObject({
        status: 400,
      })
    })
  })
})
