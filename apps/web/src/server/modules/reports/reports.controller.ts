import 'server-only'
import { fmtDateShort, fmtTime, unitLabel } from '@fms/domain'
import { UNIT_ID_RE } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { HAUL_LABEL, totalHauledNote } from '@/lib/haul-plan'
import { localized, tr, trData } from '@/lib/i18n'
import { CLASS_LABEL, labelOf, OVERSPEED_STATUS, STATUS_LABEL, SUSPECT_REASON } from '@/lib/status'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { siteNow } from '../units/units.controller'
import { buildCsv } from './csv'
import { buildWorkbook, FMT, type SheetSpec } from './excel'
import { p2hSheets } from './p2h-report'
import { periodQuery, resolvePeriod } from './period'
import * as service from './reports.service'

async function period(req: Request) {
  const q = periodQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  return resolvePeriod(q, await siteNow())
}
const unitParam = (req: Request) =>
  z.string().regex(UNIT_ID_RE, tr('Kode unit tidak valid')).parse(new URL(req.url).searchParams.get('unit'))

/** Tab kelompok hauling (`haul=internal|external|all`). Kosong = semua; site tanpa kelompok mengabaikannya. */
const haulView = (req: Request) =>
  z
    .enum(service.HAUL_VIEWS)
    .default('all')
    .catch('all')
    .parse(new URL(req.url).searchParams.get('haul') ?? undefined)

export async function overviewController(req: Request) {
  await requireAccess('overview', 'performance', 'reports')
  return ok(await service.overview(await period(req), haulView(req)))
}
export async function productionController(req: Request) {
  await requireAccess('production', 'reports')
  return ok(await service.production(await period(req), haulView(req)))
}
export async function unitCyclesController(req: Request) {
  await requireAccess('production', 'reports')
  return ok(await service.unitCycles(unitParam(req), await period(req), haulView(req)))
}
export async function fuelController(req: Request) {
  await requireAccess('fuel', 'reports')
  return ok(await service.fuel(await period(req), haulView(req)))
}
export async function fuelHourlyController(req: Request, rawId: string) {
  await requireAccess('fuel', 'reports')
  const id = z.string().regex(UNIT_ID_RE).parse(rawId)
  return ok(await service.fuelUnitHourly(id, await period(req)))
}
export async function safetyController(req: Request) {
  await requireAccess('safety', 'reports')
  return ok(await service.safety(await period(req)))
}
/** Statistik breakdown: preset biasa, atau rentang tanggal + jam bebas (`fromAt`/`toAt`, lihat `periodQuery`). */
export async function breakdownStatsController(req: Request) {
  await requireAccess('maintenance', 'reports')
  return ok(await service.breakdownStats(await period(req)))
}

const overspeedUpdate = z.object({
  status: z.enum(['acknowledged', 'coached', 'closed']),
  notes: z.string().trim().max(500).optional(),
})

/** Tim safety menandai overspeed: diterima / sudah dibina / ditutup, dengan catatan. */
export async function overspeedUpdateController(req: Request, rawId: string) {
  const user = await requireAccess('safety')
  const id = z.coerce.number().int().positive().parse(rawId)
  const b = await parseJson(req, overspeedUpdate)
  await service.updateOverspeed(id, b, user.userId, await siteNow())
  return ok({ id, status: b.status })
}

export const REPORT_TYPES = [
  'production',
  'ritase',
  'fuel',
  'overspeed',
  'availability',
  'timemodel',
  'p2h',
] as const
export type ReportType = (typeof REPORT_TYPES)[number]

const REPORT_TITLE: Record<ReportType, string> = localized(
  localized(
    localized({
      production: 'Laporan Produksi Harian',
      ritase: 'Laporan Ritase per Unit',
      fuel: 'Laporan Fuel & Fuel Ratio',
      overspeed: 'Laporan Overspeed',
      availability: 'Laporan Breakdown & Ketersediaan',
      timemodel: 'Laporan Jam Kerja Unit',
      p2h: 'Laporan P2H & Kesiapan Kerja',
    }),
  ),
)

const hours = (s: number | undefined) => Math.round(((s ?? 0) / 3600) * 10) / 10

/** Laporan yang dipisah internal/eksternal. */
const SPLIT_TYPES: ReadonlySet<ReportType> = new Set([
  'production',
  'ritase',
  'fuel',
  'availability',
  'timemodel',
])

type HaulReport = NonNullable<Awaited<ReturnType<typeof service.overview>>['haul']>
const share = (actual: number | null, plan: number | null) => (actual !== null && plan ? actual / plan : null)

/** Plan vs aktual per kelompok + pencapaian per jam (atau per hari), sama dengan halaman Performance. */
function haulSheets(h: HaulReport): SheetSpec[] {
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

function haulFuelSheet(groups: HaulReport['groups']): SheetSpec {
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

/** Bangun lembar laporan (dipakai pratinjau JSON & export Excel, jadi angkanya sama). */
async function buildReport(
  type: ReportType,
  req: Request,
): Promise<{ title: string; periodLabel: string; haul: service.HaulView | null; sheets: SheetSpec[] }> {
  const p = await period(req)
  // P2H dan overspeed selalu semua unit
  const haul = SPLIT_TYPES.has(type) && (await service.hasHaulGroups()) ? haulView(req) : null
  const view = haul ?? 'all'
  const title = haul && haul !== 'all' ? `${REPORT_TITLE[type]}, ${HAUL_LABEL[haul]}` : REPORT_TITLE[type]
  switch (type) {
    case 'production': {
      const [d, o, fh] = await Promise.all([
        service.production(p, view),
        service.overview(p, view),
        service.fleetHourlyReport(p, undefined, view),
      ])
      // satu tabel per material (OB dan Coal dipisah), kolom jam ikut shift terakhir periode
      const perFleet: SheetSpec[] = fh.materials.map((m) => ({
        name: tr('Per fleet {0}', trData(m.name)),
        note: fh.shift
          ? `${tr('Actual per jam: {0}, rata-rata per shift di periode ini', trData(fh.shift.name))}${
              haul ? `. ${tr('Plan bulanan klien dibagi ke fleet menurut kapasitasnya')}` : ''
            }`
          : undefined,
        columns: [
          { header: 'Fleet', key: 'fleetId', width: 7 },
          { header: tr('Nama fleet'), key: 'fleetName', width: 18 },
          { header: tr('Front loading'), key: 'frontName', width: 22 },
          { header: 'Material', key: 'material', width: 12 },
          { header: tr('Plan per jam'), key: 'plan', numFmt: FMT.int, width: 12 },
          ...fh.slotLabels.map((l, i) => ({
            header: l,
            key: `h${i}`,
            numFmt: FMT.int,
            width: 7,
            planKey: 'plan',
          })),
          { header: tr('Produksi'), key: 'volume', numFmt: FMT.int, width: 11 },
          { header: 'Problem productivity', key: 'problem', width: 30 },
        ],
        rows: m.fleets.map((f) => ({
          ...f,
          material: trData(m.name),
          plan: f.planPerHour,
          ...Object.fromEntries(f.actual.map((v, i) => [`h${i}`, v])),
        })),
      }))
      return {
        title,
        periodLabel: p.label,
        haul,
        sheets: [
          ...(o.haul ? haulSheets(o.haul) : []),
          ...(o.haul
            ? []
            : [
                {
                  name: tr('Ringkasan'),
                  summary: true,
                  columns: [
                    { header: 'Material', key: 'm', width: 14 },
                    { header: tr('Aktual'), key: 'a', numFmt: FMT.int, width: 14 },
                    { header: 'Target', key: 't', numFmt: FMT.int, width: 14 },
                    { header: tr('Capaian'), key: 'p', numFmt: FMT.pct, width: 12 },
                    { header: tr('Ritase'), key: 'r', numFmt: FMT.int, width: 10 },
                  ],
                  rows: o.production.map((x) => ({
                    m: `${trData(x.name)} (${unitLabel(x.unit)})`,
                    a: x.actual,
                    t: x.target,
                    p: x.target ? x.actual / x.target : null,
                    r: x.ritase,
                  })),
                },
              ]),
          ...perFleet,
          {
            name: tr('Harian 30 hari'),
            note: haul === 'all' ? totalHauledNote() : undefined,
            columns: [
              { header: tr('Tanggal'), key: 'day', width: 12 },
              { header: 'Material', key: 'material', width: 12 },
              { header: 'Volume', key: 'volume', numFmt: FMT.int, width: 12 },
              { header: d.haul ? 'Plan' : 'Target', key: 'target', numFmt: FMT.int, width: 12 },
              { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
            ],
            rows: d.daily.map((x) => ({ ...x, material: trData(x.materialName) })),
          },
        ],
      }
    }
    case 'ritase': {
      const d = await service.production(p, view)
      return {
        title,
        periodLabel: p.label,
        haul,
        sheets: [
          {
            name: tr('Ritase per unit'),
            columns: [
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: 'Operator', key: 'operatorName', width: 22 },
              { header: 'Fleet', key: 'fleetId', width: 7 },
              { header: tr('Front loading'), key: 'frontName', width: 22 },
              { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
              { header: 'Volume', key: 'volume', numFmt: FMT.int, width: 11 },
              { header: tr('Payload rata-rata'), key: 'avgPayload', numFmt: FMT.dec1, width: 16 },
              { header: tr('CT rata-rata (mnt)'), key: 'ct', numFmt: FMT.dec1, width: 17 },
              { header: tr('Rit/jam'), key: 'ritPerHour', numFmt: FMT.dec2 },
            ],
            rows: d.units.map((u) => ({ ...u, ct: u.avgCycleS != null ? u.avgCycleS / 60 : null })),
          },
          {
            name: tr('Perlu dicek'),
            columns: [
              { header: tr('Waktu'), key: 'ts', numFmt: FMT.dt, width: 18 },
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: 'Fleet', key: 'fleetId', width: 7 },
              { header: tr('Alasan'), key: 'suspectReason', width: 22 },
            ],
            rows: d.suspects.map((s) => ({
              ...s,
              ts: new Date(s.dumpEndAt),
              suspectReason: labelOf(SUSPECT_REASON, s.suspectReason),
            })),
          },
        ],
      }
    }
    case 'fuel': {
      const d = await service.fuel(p, view)
      return {
        title,
        periodLabel: p.label,
        haul,
        sheets: [
          ...(d.haul ? [haulFuelSheet(d.haul.groups)] : []),
          {
            name: tr('Per unit'),
            columns: [
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: 'Model', key: 'modelId', width: 12 },
              { header: tr('Fuel masuk (L)'), key: 'inL', numFmt: FMT.int, width: 11 },
              { header: tr('Fuel balik ke tangki (L)'), key: 'outL', numFmt: FMT.int, width: 11 },
              { header: tr('Terpakai (L)'), key: 'usedL', numFmt: FMT.int, width: 12 },
              { header: tr('HM'), key: 'engineH', numFmt: FMT.dec1 },
              { header: tr('Fuel rate (L/jam)'), key: 'rateLph', numFmt: FMT.dec1, width: 16 },
              { header: tr('Standar (L/jam)'), key: 'standardLph', numFmt: FMT.dec1, width: 15 },
              { header: tr('Fuel idle (L)'), key: 'idleFuelL', numFmt: FMT.dec1, width: 12 },
            ],
            rows: d.units,
          },
          {
            name: tr('Fuel ratio fleet'),
            columns: [
              { header: 'Fleet', key: 'fleetId', width: 8 },
              { header: 'Material', key: 'material', width: 12 },
              { header: tr('Produksi'), key: 'volume', numFmt: FMT.int, width: 12 },
              { header: 'Fuel (L)', key: 'liter', numFmt: FMT.int, width: 12 },
              {
                header: d.haul ? 'Fuel ratio (L/ton km)' : 'Fuel ratio',
                key: 'ratio',
                numFmt: d.haul ? FMT.dec3 : FMT.dec2,
                width: d.haul ? 20 : 11,
              },
              { header: d.haul ? 'Plan' : 'Target', key: 'target', numFmt: d.haul ? FMT.dec3 : FMT.dec2 },
            ],
            rows: d.fleets.map((f) => ({ ...f, material: trData(f.materialName) })),
          },
          {
            name: tr('Isi ulang'),
            columns: [
              { header: tr('Waktu'), key: 'ts', numFmt: FMT.dt, width: 18 },
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: tr('Isi (L)'), key: 'liters', numFmt: FMT.dec1, width: 10 },
              {
                header: tr('Terpakai flow meter (L)'),
                key: 'consumedSincePrevL',
                numFmt: FMT.dec1,
                width: 22,
              },
              { header: tr('Selisih (%)'), key: 'deviationPct', numFmt: FMT.dec1, width: 11 },
              { header: tr('Perlu dicek'), key: 'flag', width: 11 },
            ],
            rows: d.refuels.map((r) => ({ ...r, ts: new Date(r.ts), flag: r.flagged ? tr('Ya') : '' })),
          },
        ],
      }
    }
    case 'overspeed': {
      const d = await service.safety(p)
      return {
        title,
        periodLabel: p.label,
        haul,
        sheets: [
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
        ],
      }
    }
    case 'availability':
    case 'timemodel': {
      const d = await service.breakdownStats(p, view)
      const o = await service.overview(p, view)
      const sheets: SheetSpec[] = [
        {
          name: tr('PA per unit'),
          columns: [
            { header: 'Unit', key: 'unitId', width: 9 },
            { header: tr('Kelas'), key: 'cls', width: 12 },
            { header: 'PA', key: 'pa', numFmt: FMT.pct },
            { header: 'UA', key: 'ua', numFmt: FMT.pct },
            { header: tr('EWH (jam)'), key: 'ewhH', numFmt: FMT.dec1, width: 11 },
            { header: tr('Breakdown (jam)'), key: 'breakdownH', numFmt: FMT.dec1, width: 15 },
          ],
          rows: d.perUnit.map((u) => ({ ...u, cls: labelOf(CLASS_LABEL, u.cls) })),
        },
        {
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
          rows: o.timeByClass.map((c) => ({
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
        },
      ]
      if (type === 'availability') {
        sheets.push({
          name: tr('Kategori breakdown'),
          columns: [
            { header: tr('Kategori'), key: 'name', width: 24 },
            { header: tr('Jumlah'), key: 'count', numFmt: FMT.int },
            { header: tr('Total jam'), key: 'hours', numFmt: FMT.dec1 },
          ],
          rows: d.categories,
        })
      } else {
        sheets.push({
          name: tr('Delay dan standby per unit'),
          columns: [
            { header: 'Unit', key: 'unitId', width: 9 },
            { header: tr('Kelas'), key: 'cls', width: 14 },
            { header: 'Status', key: 'status', width: 12 },
            { header: tr('Alasan'), key: 'reason', width: 34 },
            { header: tr('Total jam'), key: 'hours', numFmt: FMT.dec2, width: 12 },
          ],
          rows: (await service.idleByReason(p, view)).map((r) => ({
            ...r,
            cls: labelOf(CLASS_LABEL, r.cls),
            status: STATUS_LABEL[r.status],
            reason: r.reason ?? tr('Tanpa alasan'),
          })),
        })
      }
      return { title, periodLabel: p.label, haul, sheets }
    }
    case 'p2h':
      return { title, periodLabel: p.label, haul, sheets: p2hSheets(await service.p2h(p)) }
  }
}

/** GET /api/reports/p2h/:sessionId: rincian checklist P2H + form bugar satu sesi (akses sama dengan Laporan). */
export async function reportDetailController(_req: Request, rawType: string, rawId: string) {
  await requireAccess('reports')
  z.literal('p2h').parse(rawType)
  const id = z.coerce.number().int().positive().parse(rawId)
  return ok(await service.p2hSessionDetail(id))
}

export async function reportController(req: Request, rawType: string) {
  await requireAccess('reports')
  const type = z.enum(REPORT_TYPES).parse(rawType)
  const r = await buildReport(type, req)
  const format = new URL(req.url).searchParams.get('format') ?? 'json'
  if (format !== 'xlsx' && format !== 'csv') return ok(r)
  const site = loadSiteConfig().site.name
  const slug = r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const xlsx = format === 'xlsx'
  return new NextResponse(
    xlsx
      ? new Uint8Array(await buildWorkbook(r.title, r.periodLabel, site, r.sheets))
      : buildCsv(r.title, r.periodLabel, site, r.sheets),
    {
      headers: {
        'Content-Type': xlsx
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug}.${format}"`,
        'Cache-Control': 'no-store',
      },
    },
  )
}
