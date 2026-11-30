import 'server-only'
import { sessionSummary } from '@fms/db'
import { crewOfShift, fmtDate, fmtTime, type ShiftInfo, shiftAt, shiftByDate } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import {
  ATTENDANCE_TAG_LABEL,
  type AttendanceDetail,
  type AttendanceShift,
  type AttendanceView,
  noteText,
  P2H_STATE_LABEL,
  statusText,
} from '@/lib/attendance'
import { tr, trData } from '@/lib/i18n'
import { p2hFindingViews } from '@/lib/p2h'
import { db } from '../../db'
import { Errors } from '../../http'
import { buildWorkbook, FMT, type SheetSpec } from '../reports/excel'
import { siteNow } from '../units/units.controller'
import { attendanceRaw } from './attendance.repository'
import { buildRow, orderRows, p2hState, type RawAttendance, sessionNote, summarize } from './attendance.rows'
import type { AttendanceQuery } from './attendance.schema'

function shiftView(s: ShiftInfo): AttendanceShift {
  return {
    code: s.code,
    name: trData(s.name),
    date: s.shiftDate,
    start: s.start.toISOString(),
    end: s.end.toISOString(),
    crew: crewOfShift(s.code),
  }
}

function pickShift(q: AttendanceQuery, now: Date): ShiftInfo {
  return q.date && q.shift ? shiftByDate(q.date, q.shift) : shiftAt(now)
}

function rowsFor(raws: RawAttendance[], s: ShiftInfo, now: Date) {
  const ctx = { shiftStart: s.start, shiftEnd: s.end, shiftCrew: crewOfShift(s.code), now }
  return orderRows(raws.map((r) => buildRow(r, ctx)))
}

async function viewFor(s: ShiftInfo, now: Date): Promise<AttendanceView> {
  const raws = await attendanceRaw({ shiftDate: s.shiftDate, shiftCode: s.code, crew: crewOfShift(s.code) })
  const rows = rowsFor(raws, s, now)
  return { shift: shiftView(s), now: now.toISOString(), summary: summarize(rows), rows }
}

/** Layar Kehadiran satu shift (tanpa tanggal/shift = shift berjalan menurut jam site). */
export async function attendance(q: AttendanceQuery): Promise<AttendanceView> {
  const now = await siteNow()
  return viewFor(pickShift(q, now), now)
}

/** Laci rincian satu operator: semua sesinya di shift itu, sesi terbuka diringkas sampai sekarang. */
export async function operatorDetail(operatorId: string, q: AttendanceQuery): Promise<AttendanceDetail> {
  const now = await siteNow()
  const s = pickShift(q, now)
  const [raw] = await attendanceRaw({
    shiftDate: s.shiftDate,
    shiftCode: s.code,
    crew: crewOfShift(s.code),
    operatorId,
  })
  if (!raw) throw Errors.notFound(tr('Operator {0} di shift ini', operatorId))
  const [row] = rowsFor([raw], s, now)
  if (!row) throw Errors.notFound(tr('Operator {0} di shift ini', operatorId))
  const sessions = await Promise.all(
    [...raw.sessions]
      .sort((a, b) => a.loginAt.getTime() - b.loginAt.getTime() || a.id - b.id)
      .map(async (x) => {
        const live = x.logoutAt === null
        const summary = live
          ? await sessionSummary(db(), {
              unitId: x.unitId,
              from: x.loginAt,
              to: now,
              hmStart: x.hmLogin,
              hmEnd: null,
            })
          : x.summary
        return {
          id: x.id,
          unitId: x.unitId,
          source: x.source,
          loginAt: x.loginAt.toISOString(),
          logoutAt: x.logoutAt?.toISOString() ?? null,
          endReason: x.endReason,
          note: sessionNote(x, raw.operatorId),
          hmLogin: x.hmLogin,
          hmLogout: x.hmLogout,
          hmLogoutSource: x.hmLogoutSource,
          p2h: {
            state: p2hState(x.p2h),
            failed: p2hFindingViews(x.p2h, 'failed'),
            warnings: p2hFindingViews(x.p2h, 'warnings'),
          },
          fitRisks: x.fitRisks ?? null,
          summary,
          summaryLive: live,
        }
      }),
  )
  return { shift: shiftView(s), row, sessions }
}

const dash = (v: string | null | undefined) => (v ? v : '-')

/** Excel satu tanggal: sheet DS lalu NS, baris dan teks sama dengan layar. */
export async function exportAttendance(date: string): Promise<{ file: Buffer; filename: string }> {
  const now = await siteNow()
  const title = tr('Laporan Kehadiran Operator')
  const sheets: SheetSpec[] = []
  for (const code of ['DS', 'NS'] as const) {
    const v = await viewFor(shiftByDate(date, code), now)
    sheets.push({
      name: v.shift.name,
      columns: [
        { header: tr('Operator'), key: 'name', width: 26 },
        { header: tr('NIK'), key: 'employeeNo', width: 14 },
        { header: tr('Unit terjadwal'), key: 'scheduledUnitId', width: 14 },
        { header: tr('Unit dipakai'), key: 'usedUnitId', width: 13 },
        { header: tr('Label'), key: 'tag', width: 15 },
        { header: tr('Masuk|jam'), key: 'in', width: 9 },
        { header: tr('Status'), key: 'status', width: 22 },
        { header: tr('P2H'), key: 'p2h', width: 12 },
        { header: tr('HM awal'), key: 'hmStart', numFmt: FMT.dec1, width: 11 },
        { header: tr('Pulang|jam'), key: 'out', width: 9 },
        { header: tr('HM akhir'), key: 'hmEnd', numFmt: FMT.dec1, width: 11 },
        { header: tr('Durasi (jam)'), key: 'hours', numFmt: FMT.dec1, width: 12 },
        { header: tr('Keterangan'), key: 'note', width: 32 },
      ],
      rows: v.rows.map((r) => ({
        name: r.name,
        employeeNo: dash(r.employeeNo),
        scheduledUnitId: dash(r.scheduledUnitId),
        usedUnitId: dash(r.usedUnitId),
        tag: r.tag ? ATTENDANCE_TAG_LABEL[r.tag] : '',
        in: r.firstLoginAt ? fmtTime(r.firstLoginAt) : '-',
        status: statusText(r),
        p2h: P2H_STATE_LABEL[r.p2h],
        hmStart: r.hmStart,
        out: r.lastLogoutAt ? fmtTime(r.lastLogoutAt) : '-',
        hmEnd: r.hmEnd,
        hours: r.workSeconds === null ? null : Math.round((r.workSeconds / 3600) * 10) / 10,
        note: noteText(r.note),
      })),
    })
  }
  const file = await buildWorkbook(title, fmtDate(date), loadSiteConfig().site.name, sheets)
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return { file, filename: `${slug}-${date}.xlsx` }
}
