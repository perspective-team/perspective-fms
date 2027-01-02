import 'server-only'
import {
  currentShiftSchedule,
  fmtMonthYear,
  fuelRatioUnit,
  shiftAtIn,
  siteDate,
  startOfSiteDate,
  unitLabel,
} from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { z } from 'zod'
import { HAUL_LABEL, pickYear, planMonths, planYears, totalHauledNote } from '@/lib/haul-plan'
import { tr, trData } from '@/lib/i18n'
import { productionSeries } from '@/lib/production-series'
import { FOLLOW_UP, filterEvents, filterOperators, type SafetyFilter, SEVERITIES } from '@/lib/safety'
import { ACTION_STATUS, ALERT_STATUS, CLASS_LABEL, FATIGUE_LEVEL, labelOf } from '@/lib/status'
import { EXPORT_MAX } from '../alerts/alerts.schema'
import * as actions from '../corrective-actions/corrective-actions.service'
import * as haulPlans from '../haul-plans/haul-plans.service'
import { buildWorkbook, FMT, type SheetSpec } from './excel'
import type { Period } from './period'
import { haulSheets, overspeedSheets, share, timeClassSheet } from './report-sheets'
import * as service from './reports.service'

// Export Excel halaman Safety dan Performance: isinya mengikuti filter yang sedang dipakai di layar.

const followKeys = FOLLOW_UP.map((f) => f.key)
export const safetyFilter = z.object({
  sev: z.enum(['all', ...SEVERITIES]).default('all'),
  follow: z.enum(['all', ...followKeys]).default('all'),
  unit: z.string().max(20).default('all'),
  q: z.string().trim().max(100).default(''),
})

/** Tahun tabel 12 bulan yang dipilih di layar. Kosong = tahun berjalan. */
export const planYearParam = z
  .string()
  .regex(/^20\d\d$/)
  .nullable()

const book = (title: string, p: Period, sheets: SheetSpec[]) =>
  buildWorkbook(title, p.label, loadSiteConfig().site.name, sheets)

export async function exportSafety(p: Period, f: SafetyFilter, now: Date) {
  const d = await service.safety(p, EXPORT_MAX + 1)
  const cut = <T>(rows: T[]) => ({
    rows: rows.slice(0, EXPORT_MAX),
    note:
      rows.length > EXPORT_MAX
        ? tr('Hanya {0} kejadian terbaru (batas export). Persempit periode.', EXPORT_MAX)
        : undefined,
  })
  // pencarian lokasi memakai bahasa yang tampil di layar
  const all = cut(d.events.map((e) => ({ ...e, locationLabel: e.locationLabel && trData(e.locationLabel) })))
  const fatigue = cut(d.fatigue)
  const violations = cut(d.violations)
  const [events, operators] = overspeedSheets({
    events: filterEvents(all.rows, f),
    operators: filterOperators(d.operators, all.rows, f.q),
  })
  const at = { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 }
  const unit = { header: 'Unit', key: 'unitId', width: 9 }
  const location = { header: tr('Lokasi'), key: 'locationLabel', width: 34 }
  const file = await book('Safety', p, [
    {
      ...events,
      note: all.note,
      columns: [...events.columns, { header: tr('Catatan'), key: 'notes', width: 40 }],
    },
    {
      ...operators,
      columns: [
        ...operators.columns,
        { header: tr('Per 100 jam'), key: 'per100h', numFmt: FMT.dec1, width: 12 },
      ],
    },
    {
      name: tr('Fatigue operator'),
      note: fatigue.note,
      columns: [
        at,
        unit,
        { header: 'Operator', key: 'operatorName', width: 22 },
        location,
        { header: tr('Tingkat'), key: 'level', width: 14 },
        { header: tr('Tindak lanjut'), key: 'state', width: 14 },
      ],
      rows: fatigue.rows.map((r) => ({
        ...r,
        at: new Date(r.createdAt),
        level: FATIGUE_LEVEL[r.severity],
        state: labelOf(ALERT_STATUS, r.status),
      })),
    },
    {
      name: tr('Masuk area terlarang'),
      note: violations.note,
      columns: [
        at,
        unit,
        { header: tr('Kejadian'), key: 'title', width: 44 },
        location,
        { header: tr('Tindak lanjut'), key: 'state', width: 14 },
      ],
      rows: violations.rows.map((r) => ({
        ...r,
        at: new Date(r.createdAt),
        state: r.status === 'resolved' ? tr('Selesai') : tr('Terbuka'),
      })),
    },
  ])
  return { file, filename: `safety-${siteDate(now)}.xlsx` }
}

type Overview = Awaited<ReturnType<typeof service.overview>>
type KpiRow = {
  group?: string
  kpi: string
  unit: string
  actual: number | null
  plan?: number | null
  full?: number | null
  fmt: string
  /** persen capaian cuma untuk baris yang di layar juga punya */
  pct?: number | null
}

/** Angka kartu dan grafik plan vs aktual. Site tanpa kelompok hauling: per material. */
function kpiSheet(d: Overview): SheetSpec {
  const hour = tr('jam')
  const rows: KpiRow[] = []
  const row = (kpi: string, unit: string, fmt: string, actual: number | null, x: Partial<KpiRow> = {}) =>
    rows.push({ kpi, unit, fmt, actual, ...x })
  const groups = d.haul?.groups
  if (groups) {
    for (const g of groups) {
      const group = HAUL_LABEL[g.group]
      const metric = (kpi: string, unit: string, m: typeof g.production) =>
        row(kpi, unit, FMT.int, m.actual, {
          group,
          plan: m.plan.now,
          full: m.plan.full,
          pct: share(m.actual, m.plan.now),
        })
      metric(tr('Produksi'), 'ton', g.production)
      row(tr('Ritase'), tr('rit'), FMT.int, g.ritase, { group })
      metric(tr('Fuel consumption truk'), 'L', g.fuel)
      row('Fuel ratio', 'L/ton km', FMT.dec3, g.fuelRatio.actual, {
        group,
        plan: g.fuelRatio.plan,
        pct: share(g.fuelRatio.actual, g.fuelRatio.plan),
      })
      metric(tr('EWH truk'), hour, g.ewh)
      for (const [label, n] of [
        ['Running', g.units.running],
        ['Breakdown', g.units.breakdown],
        ['Standby', g.units.standby],
      ] as const)
        row(tr('Rata-rata unit {0}', label), 'unit', FMT.dec1, n, { group })
    }
  } else {
    for (const m of d.production) {
      const name = trData(m.name)
      row(tr('Produksi {0}', name), unitLabel(m.unit), FMT.int, m.actual, {
        plan: m.target,
        full: m.target,
        pct: share(m.actual, m.target),
      })
      row(tr('Ritase {0}', name), tr('rit'), FMT.int, m.ritase)
      row(tr('Fuel ratio {0}', name), fuelRatioUnit(m.unit), FMT.dec2, d.fuelRatio[m.materialCode] ?? null, {
        plan: d.fuelRatioTarget[m.materialCode] ?? null,
      })
    }
    const unitOf = (kind: string) => d.production.find((m) => m.kind === kind)?.unit
    row(
      'Stripping ratio',
      `${unitLabel(unitOf('waste') ?? 'BCM')}/${unitLabel(unitOf('product') ?? 'TON')}`,
      FMT.dec2,
      d.stripRatio,
      { plan: d.stripRatioPlan },
    )
  }
  const group = d.haul ? (d.haul.view === 'all' ? tr('Semua unit') : HAUL_LABEL[d.haul.view]) : undefined
  row('Fuel consumption', 'L', FMT.int, d.fuel.totalL, { group })
  for (const k of ['PA', 'UA'] as const)
    row(k, '%', FMT.pct, d.timeModel[k], { group, plan: d.availabilityTarget[k] / 100 })
  row('EWH', hour, FMT.int, d.timeModel.EWH / 3600, { group })
  return {
    name: 'KPI',
    note: d.haul?.view === 'all' ? totalHauledNote() : undefined,
    summary: true,
    columns: [
      ...(groups ? [{ header: tr('Kelompok'), key: 'group', width: 20 }] : []),
      { header: 'KPI', key: 'kpi', width: 30 },
      { header: tr('Satuan'), key: 'unit', width: 12 },
      { header: tr('Aktual'), key: 'actual', fmtKey: 'fmt', width: 14 },
      {
        header: groups ? tr('Plan sampai saat ini') : 'Target',
        key: 'plan',
        fmtKey: 'fmt',
        width: groups ? 20 : 14,
      },
      { header: tr('Capaian'), key: 'pct', numFmt: FMT.pct, width: 12 },
      ...(groups ? [{ header: tr('Plan penuh'), key: 'full', fmtKey: 'fmt', width: 14 }] : []),
    ],
    rows,
  }
}

function productionSheet(d: Overview): SheetSpec {
  const s = productionSeries(d)
  return {
    name: s.daily ? tr('Produksi per hari') : tr('Produksi per jam'),
    columns: [
      { header: s.daily ? tr('Tanggal') : tr('Jam'), key: 't', width: 12 },
      ...s.mats.map((m, i) => ({
        header: `${trData(m.name)} (${unitLabel(m.unit)})`,
        key: `m${i}`,
        numFmt: FMT.int,
        width: 16,
      })),
    ],
    rows: s.labels.map((t, i) => ({
      t,
      ...Object.fromEntries(s.values.map((v, mi) => [`m${mi}`, v[i] ?? 0])),
    })),
  }
}

async function monthlySheet(
  h: NonNullable<Overview['haul']>,
  picked: string | null,
  now: Date,
): Promise<SheetSpec> {
  const plans = await haulPlans.list()
  const groups = h.groups.map((g) => g.group)
  // tahun hari produksi berjalan, sama dengan layar
  const thisYear = shiftAtIn(currentShiftSchedule(), now).shiftDate.slice(0, 4)
  const year = pickYear(planYears(plans, groups, thisYear), picked, thisYear)
  return {
    name: tr('Plan vs aktual 12 bulan'),
    note: tr('Tahun {0}, tidak ikut periode. Aktual dari Excel klien, bukan hitungan ritase FMS.', year),
    columns: [
      { header: tr('Kelompok'), key: 'group', width: 20 },
      { header: tr('Bulan'), key: 'month', width: 14 },
      { header: tr('Plan (ton)'), key: 'plan', numFmt: FMT.int, width: 14 },
      { header: tr('Aktual (ton)'), key: 'actual', numFmt: FMT.int, width: 14 },
      { header: tr('Capaian'), key: 'pct', numFmt: FMT.pct, width: 12 },
      { header: tr('Selisih (ton)'), key: 'diff', numFmt: FMT.int, width: 14 },
    ],
    rows: groups.flatMap((g) =>
      planMonths(plans, g, year).map((m) => ({
        group: HAUL_LABEL[g],
        month: fmtMonthYear(startOfSiteDate(`${m.month}-01`)),
        plan: m.plan,
        actual: m.actual,
        pct: share(m.actual, m.plan),
        diff: m.plan === null || m.actual === null ? null : m.actual - m.plan,
      })),
    ),
  }
}

export async function exportPerformance(p: Period, view: service.HaulView, year: string | null, now: Date) {
  const [d, list] = await Promise.all([service.overview(p, view), actions.list(now)])
  const fuel = new Map(d.fuel.units.map((u) => [u.unitId, u.usedL]))
  const file = await book(view !== 'all' && d.haul ? `Performance, ${HAUL_LABEL[view]}` : 'Performance', p, [
    kpiSheet(d),
    // lembar pertamanya (produksi per kelompok) sudah ada di KPI
    ...(d.haul ? haulSheets(d.haul).slice(1) : [productionSheet(d)]),
    ...(d.haul ? [await monthlySheet(d.haul, year, now)] : []),
    timeClassSheet(d.timeByClass),
    {
      name: tr('Per unit'),
      columns: [
        { header: 'Unit', key: 'unitId', width: 9 },
        { header: tr('Kelas'), key: 'cls', width: 14 },
        { header: 'PA', key: 'PA', numFmt: FMT.pct },
        { header: 'UA', key: 'UA', numFmt: FMT.pct },
        { header: tr('EWH (jam)'), key: 'ewh', numFmt: FMT.dec1, width: 11 },
        { header: 'Fuel (L)', key: 'fuel', numFmt: FMT.int, width: 12 },
      ],
      rows: d.unitModels
        .toSorted((a, b) => a.unitId.localeCompare(b.unitId))
        .map((u) => ({
          ...u,
          cls: labelOf(CLASS_LABEL, u.cls),
          ewh: u.EWH / 3600,
          fuel: fuel.get(u.unitId) ?? null,
        })),
    },
    {
      name: tr('Pareto kendala'),
      columns: [
        { header: tr('Kendala'), key: 'label', width: 40 },
        { header: tr('Jam'), key: 'hours', numFmt: FMT.dec1, width: 10 },
        { header: tr('Kumulatif'), key: 'cumPct', numFmt: FMT.pct, width: 12 },
      ],
      rows: d.constraints,
    },
    {
      name: tr('Tindakan perbaikan'),
      note: tr('Semua tindakan, tidak ikut periode. Jam per hari yang turun berarti membaik.'),
      columns: [
        { header: tr('Tindakan'), key: 'title', width: 40 },
        { header: tr('Kendala'), key: 'problemLabel', width: 30 },
        { header: tr('Keterangan'), key: 'description', width: 50 },
        { header: 'PIC', key: 'pic', width: 20 },
        { header: tr('Jatuh tempo'), key: 'dueDate', width: 13 },
        { header: 'Status', key: 'state', width: 12 },
        { header: tr('Sebelum (jam/hari)'), key: 'before', numFmt: FMT.dec1, width: 18 },
        { header: tr('Sesudah (jam/hari)'), key: 'after', numFmt: FMT.dec1, width: 18 },
        { header: tr('Perubahan'), key: 'delta', numFmt: FMT.pct, width: 12 },
      ],
      rows: list.map((a) => ({
        ...a,
        state: ACTION_STATUS[a.status],
        before: a.improvement.beforePerDay,
        after: a.improvement.afterPerDay,
        delta: a.improvement.deltaPct,
      })),
    },
  ])
  return { file, filename: `performance-${siteDate(now)}.xlsx` }
}
