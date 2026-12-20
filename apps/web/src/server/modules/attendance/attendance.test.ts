// Tes service Kehadiran: query layar, laci rincian, dan Excel di DB lokal lewat withRollback
// (butuh `make infra && make seed`). Redis (jam site) di-mock.
import type { Db } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import ExcelJS from 'exceljs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { statusText } from '@/lib/attendance'

vi.mock('server-only', () => ({}))

let simTime: string | null = null
vi.mock('@/server/redis', () => ({ redis: () => ({ hget: vi.fn(async () => simTime) }) }))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))

const { bindTx } = await import('@/server/test-db-mock')
const { attendance, operatorDetail, exportAttendance } = await import('./attendance.service')
const { runWithLocale } = await import('@/server/i18n')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const wita = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+08:00`)
const t = (hhmm: string) => wita(DAY, hhmm)

async function ins(
  sql: Db,
  o: {
    op: string
    unit: string
    source?: 'tablet' | 'sim'
    login: string
    logout?: string
    reason?: string
    date?: string
  },
) {
  const date = o.date ?? DAY
  await sql`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, logout_at, end_reason,
                                  hm_login, p2h, source)
    VALUES (${o.unit}, ${o.op}, ${date}, 'DS', ${wita(date, o.login)}, ${o.logout ? wita(date, o.logout) : null},
            ${o.reason ?? null}, ${o.source === 'sim' ? null : 100},
            ${sql.json({ failed: [], reasons: {} } as never)}, ${o.source ?? 'tablet'})`
}

async function scheduledCount(sql: Db, crew: 'A' | 'B'): Promise<number> {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM unit_roster r
    JOIN unit u ON u.id = r.unit_id JOIN operator o ON o.id = r.operator_id
    WHERE r.crew = ${crew} AND u.is_active AND u.devices->>'tablet' IS NOT NULL AND o.is_active`
  return r?.n ?? 0
}

/** Data DS 2020-03-02 sesuai tabel rencana. */
async function seedMix(sql: Db) {
  bindTx(sql)
  await sql`DELETE FROM operator_session WHERE shift_date IN (${DAY}, '2020-03-03')`
  await ins(sql, {
    op: 'OPR-1001',
    unit: 'DT-101',
    source: 'sim',
    login: '06:10',
    logout: '18:00',
    reason: 'shift_end',
  })
  await ins(sql, { op: 'OPR-1002', unit: 'DT-102', login: '06:23' })
  await ins(sql, {
    op: 'OPR-1003',
    unit: 'DT-103',
    source: 'sim',
    login: '06:08',
    logout: '07:00',
    reason: 'replaced',
  })
  await ins(sql, { op: 'OPR-1003', unit: 'DT-305', login: '07:00' })
  await ins(sql, {
    op: 'OPR-1025',
    unit: 'DT-305',
    source: 'sim',
    login: '06:12',
    logout: '07:00',
    reason: 'replaced',
  })
  await ins(sql, { op: 'OPR-1004', unit: 'DT-104', login: '06:05', logout: '20:00', reason: 'timeout' })
  await ins(sql, { op: 'OPR-1073', unit: 'DT-106', login: '06:40' })
  await ins(sql, { op: 'OPR-1037', unit: 'DT-107', login: '06:30' })
}

describe.skipIf(skip)('kehadiran (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('campuran sesi tablet/sim/replaced/timeout', async () => {
    simTime = t('21:00').toISOString()
    await withRollback(async (sql) => {
      await seedMix(sql)
      const n = await scheduledCount(sql, 'A')
      expect(n).toBe(33) // 35 unit seed (excavator dihapus 10 Des): 33 ber-tablet (DT-108 + DT-214 cadangan ikut)
      const v = await attendance({ date: DAY, shift: 'DS' })
      expect(v.shift).toMatchObject({ code: 'DS', date: DAY, crew: 'A' })
      expect(v.summary).toEqual({
        scheduled: n,
        onTime: 4,
        late: 1,
        notYet: 0,
        absent: n - 5,
        offSchedule: 2,
      })
      expect(v.rows).toHaveLength(n + 2)
      const row = (id: string) => v.rows.find((r) => r.operatorId === id)
      expect(row('OPR-1001')).toMatchObject({
        status: 'on_time',
        note: { kind: 'shift_end', at: t('18:00').toISOString() },
      })
      expect(row('OPR-1002')).toMatchObject({ status: 'late', lateMin: 23, note: { kind: 'working' } })
      expect(row('OPR-1003')).toMatchObject({ status: 'on_time', tag: 'moved', usedUnitId: 'DT-305' })
      expect(row('OPR-1025')).toMatchObject({
        status: 'on_time',
        note: { kind: 'replaced', byName: 'Dedi Kurniawan', toUnitId: null, at: t('07:00').toISOString() },
      })
      expect(row('OPR-1004')).toMatchObject({ status: 'on_time', note: { kind: 'timeout' } })
      expect(row('OPR-1073')).toMatchObject({
        status: 'off_schedule',
        tag: 'substitute',
        usedUnitId: 'DT-106',
      })
      expect(row('OPR-1037')).toMatchObject({ status: 'off_schedule', tag: 'off_schedule' })
      // di luar jadwal di belakang, urut jam masuk
      expect(v.rows.slice(-2).map((r) => r.operatorId)).toEqual(['OPR-1037', 'OPR-1073'])
    })
  })

  it('tanpa tanggal dan shift: shift berjalan dari jam site', async () => {
    simTime = t('10:00').toISOString()
    await withRollback(async (sql) => {
      bindTx(sql)
      const v = await attendance({})
      expect(v.shift).toMatchObject({ code: 'DS', date: DAY, crew: 'A' })
      expect(v.now).toBe(t('10:00').toISOString())
    })
  })

  it('shift berikutnya: semua terjadwal Belum hadir; shift lewat tanpa sesi: semua Tidak hadir', async () => {
    await withRollback(async (sql) => {
      bindTx(sql)
      await sql`DELETE FROM operator_session WHERE shift_date IN (${DAY}, '2020-03-03')`
      const nB = await scheduledCount(sql, 'B')
      simTime = t('10:00').toISOString()
      const next = await attendance({ date: DAY, shift: 'NS' })
      expect(next.shift.crew).toBe('B')
      expect(next.summary).toEqual({
        scheduled: nB,
        onTime: 0,
        late: 0,
        notYet: nB,
        absent: 0,
        offSchedule: 0,
      })
      simTime = wita('2020-03-04', '12:00').toISOString()
      const past = await attendance({ date: '2020-03-03', shift: 'DS' })
      expect(past.rows.every((r) => r.status === 'absent')).toBe(true)
      expect(past.summary.absent).toBe(past.summary.scheduled)
    })
  })

  it('operatorDetail: sesi, catatan, ringkasan live, 404', async () => {
    simTime = t('21:00').toISOString()
    await withRollback(async (sql) => {
      await seedMix(sql)
      const d = await operatorDetail('OPR-1003', { date: DAY, shift: 'DS' })
      expect(d.sessions).toHaveLength(2)
      const [sim, tab] = d.sessions
      expect(sim).toMatchObject({ unitId: 'DT-103', source: 'sim', hmLogin: null, summaryLive: false })
      expect(sim?.note).toMatchObject({ kind: 'replaced', toUnitId: 'DT-305' })
      expect(tab).toMatchObject({ unitId: 'DT-305', source: 'tablet', summaryLive: true })
      const live = await operatorDetail('OPR-1002', { date: DAY, shift: 'DS' })
      expect(live.sessions[0]?.summaryLive).toBe(true)
      expect(live.sessions[0]?.summary?.workSeconds).toBe(52620)
      expect(live.row.status).toBe('late')
      await expect(operatorDetail('OPR-1038', { date: DAY, shift: 'DS' })).rejects.toMatchObject({
        status: 404,
      })
    })
  })

  it('Excel berisi baris yang sama dengan layar', async () => {
    simTime = t('21:00').toISOString()
    await withRollback(async (sql) => {
      await seedMix(sql)
      const v = await attendance({ date: DAY, shift: 'DS' })
      const { file, filename } = await exportAttendance(DAY)
      expect(filename).toBe(`laporan-kehadiran-operator-${DAY}.xlsx`)
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(file as never)
      expect(wb.worksheets.map((w) => w.name)).toEqual(['Shift Siang', 'Shift Malam'])
      const ws = wb.getWorksheet('Shift Siang')
      if (!ws) throw new Error('sheet DS tidak ada')
      const names: string[] = []
      for (let i = 5; i <= ws.rowCount; i++) names.push(String(ws.getRow(i).getCell(1).value))
      expect(names).toEqual(v.rows.map((r) => r.name))
      const idx = v.rows.findIndex((r) => r.operatorId === 'OPR-1002')
      const r1002 = v.rows[idx]
      if (!r1002) throw new Error('OPR-1002 tidak ada')
      expect(ws.getRow(5 + idx).getCell(7).value).toBe(statusText(r1002))
    })
  })

  it('Excel bahasa Inggris', async () => {
    simTime = t('21:00').toISOString()
    await withRollback(async (sql) => {
      await seedMix(sql)
      await runWithLocale('en', async () => {
        const v = await attendance({ date: DAY, shift: 'DS' })
        const { file, filename } = await exportAttendance(DAY)
        expect(filename.startsWith(`operator-attendance-report-${DAY}`)).toBe(true)
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(file as never)
        expect(wb.worksheets.map((w) => w.name)).toEqual(['Day Shift', 'Night Shift'])
        const ws = wb.getWorksheet('Day Shift')
        const idx = v.rows.findIndex((r) => r.operatorId === 'OPR-1002')
        expect(ws?.getRow(5 + idx).getCell(7).value).toBe('Late (+23 min)')
      })
    })
  })
})
