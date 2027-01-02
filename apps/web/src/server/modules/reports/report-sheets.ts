import 'server-only'
import { fmtDateShort, fmtTime } from '@fms/domain'
import { HAUL_LABEL, totalHauledNote } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { CLASS_LABEL, labelOf, OVERSPEED_STATUS } from '@/lib/status'
import { EXPORT_MAX } from '../alerts/alerts.schema'
import { FMT, type SheetSpec } from './excel'
import type * as service from './reports.service'

// Lembar yang dipakai Laporan dan export halaman (Safety, Performance), jadi angkanya sama.

const hours = (s: number | undefined) => Math.round(((s ?? 0) / 3600) * 10) / 10

/** Potong di batas export. Ambil `EXPORT_MAX + 1` baris supaya ketahuan ada yang terpotong. */
export const capped = <T>(rows: T[]) => ({
  rows: rows.slice(0, EXPORT_MAX),
  note:
    rows.length > EXPORT_MAX
      ? tr('Hanya {0} kejadian terbaru (batas export). Persempit periode.', EXPORT_MAX)
      : undefined,
})

export type HaulReport = NonNullable<Awaited<ReturnType<typeof service.overview>>['haul']>
export const share = (actual: number | null, plan: number | null) =>
  actual !== null && plan ? actual / plan : null

/** Plan vs aktual per kelompok + pencapaian per jam (atau per hari), sama dengan halaman Performance. */
export function haulSheets(h: HaulReport): SheetSpec[] {
  let planSum: number | null = 0
  let actualSum: number | null = 0
  return [
    {
      name: tr('Plan vs aktual'),
      note: tr('Capaian dihitung terhadap plan sampai saat ini.'),
      summary: true,
      columns: [
        { header: tr('Kelompok'), key: 'group', width: 20 },
        { header: tr('Aktual (ton)'), key: 'actual', numFmt: FMT.int, width: 14 },
        { header: tr('Plan sampai saat ini'), key: 'plan', numFmt: FMT.int, width: 20 },
        { header: tr('Capaian'), key: 'pct', numFmt: FMT.pct, width: 12 },
        { header: tr('Plan penuh'), key: 'full', numFmt: FMT.int, width: 14 },
        { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int, width: 10 },
      ],
      rows: h.groups.map((g) => ({
        group: HAUL_LABEL[g.group],
        actual: g.production.actual,
        plan: g.production.plan.now,
        pct: share(g.production.actual, g.production.plan.now),
        full: g.production.plan.full,
        ritase: g.ritase,
      })),
    },
    {
      name: h.daily ? tr('Pencapaian per hari') : tr('Pencapaian per jam'),
      note: h.view === 'all' ? totalHauledNote() : undefined,
      columns: [
        { header: h.daily ? tr('Tanggal') : tr('Jam'), key: 't', width: 12 },
        { header: tr('Aktual (ton)'), key: 'actual', numFmt: FMT.int, width: 14, planKey: 'plan' },
        { header: 'Plan', key: 'plan', numFmt: FMT.int, width: 12 },
        { header: tr('Aktual kumulatif'), key: 'actualSum', numFmt: FMT.int, width: 17 },
        { header: tr('Plan kumulatif'), key: 'planSum', numFmt: FMT.int, width: 16 },
      ],
      rows: h.points.map((x) => {
        planSum = planSum === null || x.plan === null ? null : planSum + x.plan
        actualSum = actualSum === null || x.actual === null ? null : actualSum + x.actual
        return {
          t: h.daily ? fmtDateShort(x.t) : fmtTime(x.t),
          actual: x.actual,
          plan: x.plan,
          actualSum,
          planSum,
        }
      }),
    },
  ]
}

export function haulFuelSheet(groups: HaulReport['groups']): SheetSpec {
  return {
    name: tr('Plan vs aktual'),
    note: tr('Capaian dihitung terhadap plan sampai saat ini.'),
    summary: true,
    columns: [
      { header: tr('Kelompok'), key: 'group', width: 20 },
      { header: 'Fuel (L)', key: 'fuel', numFmt: FMT.int, width: 12 },
      { header: tr('Plan sampai saat ini'), key: 'plan', numFmt: FMT.int, width: 20 },
      { header: tr('Capaian'), key: 'pct', numFmt: FMT.pct, width: 12 },
      { header: 'Fuel ratio (L/ton km)', key: 'ratio', numFmt: FMT.dec3, width: 20 },
      { header: tr('Plan fuel ratio'), key: 'ratioPlan', numFmt: FMT.dec3, width: 16 },
    ],
    rows: groups.map((g) => ({
      group: HAUL_LABEL[g.group],
      fuel: g.fuel.actual,
      plan: g.fuel.plan.now,
      pct: share(g.fuel.actual, g.fuel.plan.now),
      ratio: g.fuelRatio.actual,
      ratioPlan: g.fuelRatio.plan,
    })),
  }
}

type Safety = Awaited<ReturnType<typeof service.safety>>
type Overview = Awaited<ReturnType<typeof service.overview>>

/** Kejadian overspeed + skor operator. */
export function overspeedSheets(d: Pick<Safety, 'events' | 'operators'>): [SheetSpec, SheetSpec] {
  return [
    {
      name: tr('Kejadian overspeed'),
      columns: [
        { header: tr('Waktu'), key: 'ts', numFmt: FMT.dt, width: 18 },
        { header: 'Unit', key: 'unitId', width: 9 },
        { header: 'Operator', key: 'operatorName', width: 22 },
        { header: tr('Lokasi'), key: 'locationLabel', width: 34 },
        { header: tr('Kecepatan tertinggi'), key: 'maxSpeedKmh', numFmt: FMT.int, width: 15 },
        { header: tr('Batas'), key: 'speedLimitKmh', numFmt: FMT.int },
        { header: tr('Durasi (dtk)'), key: 'durationS', numFmt: FMT.int, width: 12 },
        { header: tr('Tingkat'), key: 'sev', width: 10 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      rows: d.events.map((e) => ({
        ...e,
        ts: new Date(e.startedAt),
        sev: { minor: tr('Ringan'), major: tr('Sedang'), critical: tr('Berat') }[e.severity],
        status: labelOf(OVERSPEED_STATUS, e.status),
      })),
    },
    {
      name: tr('Skor operator'),
      columns: [
        { header: 'Operator', key: 'name', width: 22 },
        { header: 'Crew', key: 'crew' },
        { header: tr('Ringan'), key: 'minor', numFmt: FMT.int },
        { header: tr('Sedang'), key: 'major', numFmt: FMT.int },
        { header: tr('Berat'), key: 'critical', numFmt: FMT.int },
        { header: tr('Jam kerja'), key: 'workH', numFmt: FMT.dec1 },
        { header: tr('Skor safety'), key: 'score', numFmt: FMT.int, width: 12 },
      ],
      rows: d.operators,
    },
  ]
}

export function timeClassSheet(rows: Overview['timeByClass']): SheetSpec {
  return {
    name: tr('Model waktu per kelas'),
    columns: [
      { header: tr('Kelas'), key: 'cls', width: 14 },
      { header: tr('Operasi (jam)'), key: 'op', numFmt: FMT.dec1, width: 13 },
      { header: tr('Delay (jam)'), key: 'de', numFmt: FMT.dec1, width: 12 },
      { header: tr('Standby (jam)'), key: 'sb', numFmt: FMT.dec1, width: 13 },
      { header: tr('Breakdown (jam)'), key: 'bd', numFmt: FMT.dec1, width: 15 },
      { header: 'PA', key: 'pa', numFmt: FMT.pct },
      { header: 'UA', key: 'ua', numFmt: FMT.pct },
      { header: 'EU', key: 'eu', numFmt: FMT.pct },
      { header: tr('EWH (jam)'), key: 'ewh', numFmt: FMT.dec1, width: 11 },
    ],
    rows: rows.map((c) => ({
      cls: labelOf(CLASS_LABEL, c.cls),
      op: hours(c.seconds.operating),
      de: hours(c.seconds.delay),
      sb: hours(c.seconds.standby),
      bd: hours((c.seconds.breakdown ?? 0) + (c.seconds.maintenance ?? 0)),
      pa: c.model.PA,
      ua: c.model.UA,
      eu: c.model.EU,
      ewh: hours(c.model.EWH),
    })),
  }
}
