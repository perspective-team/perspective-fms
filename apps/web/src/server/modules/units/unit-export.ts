import 'server-only'
import { fuelRatioUnit, OVERSPEED_LABEL, siteDate, startOfSiteDate, unitLabel } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { fitRiskLabel } from '@/lib/fit-check'
import { tr, trData } from '@/lib/i18n'
import {
  ALERT_STATUS,
  BREAKDOWN_STATUS,
  FATIGUE_LEVEL,
  labelOf,
  reasonText,
  STATUS_LABEL,
} from '@/lib/status'
import type { UnitTab } from '@/lib/units'
import { EXPORT_MAX } from '../alerts/alerts.schema'
import { buildWorkbook, type Column, FMT, type SheetSpec } from '../reports/excel'
import { findingsText } from '../reports/p2h-report'
import { capped } from '../reports/report-sheets'
import { getUnitHistory } from './history.service'
import type { UnitRange } from './unit-period'
import { unitFuel, unitMaintenance, unitPerformance, unitSafety } from './unit-tabs.service'

const LIMIT = EXPORT_MAX + 1
const hours = (s: number) => s / 3600
const minutes = (s: number | null) => (s === null ? null : s / 60)
const date = (iso: string | null) => (iso ? new Date(iso) : null)

/** Excel detail satu unit untuk periode di layar: lembar Ringkasan lalu daftar tiap tab yang boleh dibuka (`tabs`). */
export async function exportUnit(id: string, r: UnitRange, tabs: readonly UnitTab[], now: Date) {
  const load = <T>(tab: UnitTab, run: () => Promise<T>) => (tabs.includes(tab) ? run() : null)
  const [perf, fuel, safety, maint, history] = await Promise.all([
    load('kinerja', () => unitPerformance(id, r)),
    load('fuel', () => unitFuel(id, r)),
    load('keselamatan', () => unitSafety(id, r, LIMIT)),
    load('perawatan', () => unitMaintenance(id, r, LIMIT)),
    load('riwayat', () => getUnitHistory(id, r.from, r.to, LIMIT)),
  ])

  const at: Column = { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 }
  const location: Column = { header: tr('Lokasi'), key: 'locationLabel', width: 34 }
  const operator: Column = { header: 'Operator', key: 'operatorName', width: 24 }
  const level: Column = { header: tr('Tingkat'), key: 'level', width: 14 }
  const hour = tr('jam')
  const minute = tr('menit')
  const summary: Record<string, unknown>[] = []
  const add = (group: string, item: string, value: number | null, unit: string, fmt: string) =>
    summary.push({ group, item, value, unit, fmt })
  const sheets: SheetSpec[] = []

  if (perf) {
    const g = 'Performance'
    if (!perf.asLoader) add(g, tr('Ritase'), perf.ritase, tr('rit'), FMT.int)
    add(
      g,
      perf.asLoader ? tr('Produksi yang dimuat alat ini') : tr('Produksi'),
      perf.materialUnit ? perf.volume : null,
      perf.materialUnit ? unitLabel(perf.materialUnit) : '',
      FMT.int,
    )
    if (!perf.asLoader) add(g, tr('Rit/jam'), perf.ritPerHour, tr('rit'), FMT.dec2)
    add(g, tr('Waktu siklus rata-rata'), minutes(perf.avgCycleS), minute, FMT.dec1)
    for (const k of ['PA', 'UA', 'EU'] as const) add(g, k, perf.model[k], '%', FMT.pct)
    add(g, 'EWH', hours(perf.model.EWH), hour, FMT.dec1)
    for (const k of ['operating', 'standby', 'delay', 'breakdown'] as const)
      add(g, STATUS_LABEL[k], hours(perf.hours[k]), hour, FMT.dec1)
    if (perf.phases) {
      const f = tr('Rata-rata per fase siklus')
      add(f, tr('Antre muat'), minutes(perf.phases.queueLoadS), minute, FMT.dec1)
      add(f, tr('Muat'), minutes(perf.phases.loadS), minute, FMT.dec1)
      add(f, tr('Angkut'), minutes(perf.phases.haulS), minute, FMT.dec1)
      add(f, tr('Antre buang'), minutes(perf.phases.queueDumpS), minute, FMT.dec1)
      add(f, tr('Buang'), minutes(perf.phases.dumpS), minute, FMT.dec1)
      add(f, tr('Kembali'), minutes(perf.phases.returnS), minute, FMT.dec1)
    }
  }
  if (fuel) {
    const g = 'Fuel'
    add(g, tr('Total liter'), fuel.usedL, 'L', FMT.int)
    add(g, tr('L/jam'), fuel.rateLph, 'L', FMT.dec1)
    add(g, 'Fuel ratio', fuel.lPerUnit, fuelRatioUnit(fuel.materialUnit ?? 'BCM'), FMT.dec2)
    add(g, tr('Fuel saat idle'), fuel.idleFuelL, 'L', FMT.int)
    const byDay = fuel.bucket === 'day'
    sheets.push(
      {
        name: byDay ? tr('Pemakaian fuel per hari') : tr('Pemakaian fuel per jam'),
        columns: [
          byDay ? { header: tr('Tanggal'), key: 'at', numFmt: FMT.date, width: 14 } : at,
          { header: tr('Liter'), key: 'usedL', numFmt: FMT.dec1, width: 10 },
        ],
        rows: fuel.series.map((s) => ({ ...s, at: byDay ? startOfSiteDate(s.at) : new Date(s.at) })),
      },
      {
        name: tr('Isi fuel'),
        columns: [
          at,
          { header: tr('Liter'), key: 'liters', numFmt: FMT.dec1, width: 10 },
          { header: 'HM', key: 'hm', numFmt: FMT.dec1, width: 12 },
          { header: tr('Sumber'), key: 'source', width: 14 },
          { header: tr('Fuelman'), key: 'fuelman', width: 22 },
        ],
        rows: fuel.refuels.map((f) => ({ ...f, at: new Date(f.ts) })),
      },
    )
  }
  if (safety) {
    const over = capped(safety.overspeeds)
    const fatigue = capped(safety.fatigue)
    const sessions = capped(safety.sessions)
    const g = tr('Keselamatan')
    add(g, 'Overspeed', over.rows.length, '', FMT.int)
    add(g, tr('Alert kelelahan'), fatigue.rows.length, '', FMT.int)
    add(g, tr('P2H tidak lolos'), sessions.rows.filter((s) => s.p2h === 'fail').length, '', FMT.int)
    sheets.push(
      {
        name: tr('Kejadian overspeed'),
        note: over.note,
        columns: [
          at,
          location,
          { header: tr('Kecepatan (km/jam)'), key: 'maxSpeedKmh', numFmt: FMT.int, width: 19 },
          { header: tr('Batas kecepatan (km/jam)'), key: 'speedLimitKmh', numFmt: FMT.int, width: 24 },
          level,
          operator,
        ],
        rows: over.rows.map((o) => ({
          ...o,
          at: new Date(o.startedAt),
          level: tr(OVERSPEED_LABEL[o.severity]),
        })),
      },
      {
        name: tr('Kejadian kelelahan'),
        note: fatigue.note,
        columns: [at, location, level, operator, { header: 'Status', key: 'state', width: 14 }],
        rows: fatigue.rows.map((f) => ({
          ...f,
          at: new Date(f.createdAt),
          level: FATIGUE_LEVEL[f.severity],
          state: labelOf(ALERT_STATUS, f.status),
        })),
      },
      {
        name: tr('Sesi login'),
        note: sessions.note,
        columns: [
          { header: 'Login', key: 'at', numFmt: FMT.dt, width: 18 },
          { header: 'Logout', key: 'out', numFmt: FMT.dt, width: 18 },
          operator,
          { header: 'P2H', key: 'result', width: 13 },
          { header: tr('Temuan'), key: 'findings', width: 50 },
          { header: tr('Bugar selamat'), key: 'fit', width: 34 },
        ],
        rows: sessions.rows.map((s) => ({
          ...s,
          at: new Date(s.loginAt),
          out: date(s.logoutAt),
          result: s.p2h === 'none' ? tr('Belum') : s.p2h === 'pass' ? tr('Lolos') : tr('Tidak lolos'),
          findings: findingsText([...s.p2hFailed, ...s.p2hWarnings]),
          fit:
            s.fitRisks === null
              ? tr('Belum')
              : s.fitRisks.map((k) => tr(fitRiskLabel(k))).join(', ') || tr('Fit'),
        })),
      },
    )
  }
  if (maint) {
    const g = tr('Perawatan')
    add(g, tr('Jumlah breakdown'), maint.reliability.count, '', FMT.int)
    add(g, 'MTBF', maint.reliability.mtbfH, hour, FMT.dec1)
    add(g, 'MTTR', maint.reliability.mttrH, hour, FMT.dec1)
  }
  // tab Perawatan dan Riwayat menampilkan breakdown yang sama
  const breakdowns = maint?.breakdowns ?? history?.breakdowns
  if (breakdowns) {
    const list = capped(breakdowns)
    sheets.push({
      name: 'Breakdown',
      note: list.note,
      columns: [
        { header: tr('Kategori'), key: 'categoryName', width: 22 },
        { header: tr('Keterangan'), key: 'description', width: 40 },
        { header: 'Status', key: 'state', width: 20 },
        { header: tr('Dilaporkan'), key: 'at', numFmt: FMT.dt, width: 18 },
        { header: tr('Selesai'), key: 'done', numFmt: FMT.dt, width: 18 },
        { header: tr('Durasi (jam)'), key: 'hours', numFmt: FMT.dec1, width: 13 },
        { header: tr('HM lapor'), key: 'hmAtReport', numFmt: FMT.dec1, width: 12 },
        { header: tr('HM selesai'), key: 'hmAtResolve', numFmt: FMT.dec1, width: 12 },
        { header: tr('Mesin hidup (jam)'), key: 'engine', numFmt: FMT.dec1, width: 18 },
        location,
        { header: tr('Mekanik'), key: 'assignedTo', width: 22 },
        operator,
      ],
      rows: list.rows.map((b) => ({
        ...b,
        state: labelOf(BREAKDOWN_STATUS, b.status),
        at: new Date(b.reportedAt),
        done: date(b.resolvedAt),
        hours: hours(b.seconds),
        engine: b.engineSeconds === null ? null : hours(b.engineSeconds),
      })),
    })
  }
  if (history) {
    const events = capped(history.events)
    sheets.push(
      {
        name: tr('Jam per status'),
        summary: true,
        columns: [
          { header: 'Status', key: 'state', width: 14 },
          { header: tr('Durasi (jam)'), key: 'hours', numFmt: FMT.dec1, width: 13 },
          { header: tr('Kali'), key: 'times', numFmt: FMT.int, width: 8 },
        ],
        rows: history.totals.map((t) => ({
          state: STATUS_LABEL[t.status],
          hours: hours(t.seconds),
          times: t.times,
        })),
      },
      {
        name: tr('Ritase per hari'),
        note: tr('Per hari kalender site.'),
        columns: [
          { header: tr('Tanggal'), key: 'at', numFmt: FMT.date, width: 14 },
          { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int, width: 10 },
        ],
        rows: history.days.map((d) => ({ at: new Date(d.start), ritase: d.ritase })),
      },
      {
        name: tr('Kejadian non-operasi'),
        note: events.note ?? tr('Delay, standby, dan breakdown 5 menit ke atas.'),
        columns: [
          { header: tr('Mulai'), key: 'at', numFmt: FMT.dt, width: 18 },
          { header: tr('Selesai'), key: 'end', numFmt: FMT.dt, width: 18 },
          { header: tr('Durasi (menit)'), key: 'minutes', numFmt: FMT.int, width: 15 },
          { header: 'Status', key: 'state', width: 14 },
          { header: tr('Alasan'), key: 'reason', width: 34 },
          operator,
        ],
        rows: events.rows.map((e) => ({
          at: new Date(e.startedAt),
          // masih berjalan di akhir periode: kosong
          end: e.ongoing ? null : new Date(e.endedAt),
          minutes: e.seconds / 60,
          state: STATUS_LABEL[e.status],
          reason: reasonText(e.reasonCode, e.reasonName && trData(e.reasonName)),
          operatorName: e.operatorName,
        })),
      },
      {
        name: 'Operator',
        columns: [
          { header: tr('Nama'), key: 'name', width: 26 },
          { header: tr('Sesi'), key: 'sessions', numFmt: FMT.int, width: 8 },
          { header: tr('Lama login (jam)'), key: 'hours', numFmt: FMT.dec1, width: 17 },
          { header: tr('Login terakhir'), key: 'at', numFmt: FMT.dt, width: 18 },
        ],
        rows: history.operators.map((o) => ({ ...o, hours: hours(o.seconds), at: new Date(o.lastLoginAt) })),
      },
    )
  }

  if (summary.length > 0)
    sheets.unshift({
      name: tr('Ringkasan'),
      summary: true,
      columns: [
        { header: tr('Bagian'), key: 'group', width: 26 },
        { header: tr('Angka'), key: 'item', width: 32 },
        { header: tr('Nilai'), key: 'value', fmtKey: 'fmt', width: 13 },
        { header: tr('Satuan'), key: 'unit', width: 10 },
      ],
      rows: summary,
    })
  const file = await buildWorkbook(`Unit ${id}`, r.label, loadSiteConfig().site.name, sheets)
  return { file, filename: `unit-${id}-${siteDate(now)}.xlsx` }
}
