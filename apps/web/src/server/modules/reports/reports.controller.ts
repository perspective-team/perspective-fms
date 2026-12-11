import 'server-only'
import { fmtDateTime, unitLabel } from '@fms/domain'
import { UNIT_ID_RE } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { localized, tr, trData } from '@/lib/i18n'
import { CLASS_LABEL, labelOf, OVERSPEED_STATUS, SUSPECT_REASON } from '@/lib/status'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { siteNow } from '../units/units.controller'
import { buildCsv } from './csv'
import { buildWorkbook, FMT, type SheetSpec } from './excel'
import { p2hSheets } from './p2h-report'
import { MAX_CUSTOM_DAYS, periodQuery, resolvePeriod } from './period'
import * as service from './reports.service'

async function period(req: Request) {
  const q = periodQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  return resolvePeriod(q, await siteNow())
}
const unitParam = (req: Request) =>
  z.string().regex(UNIT_ID_RE, tr('Kode unit tidak valid')).parse(new URL(req.url).searchParams.get('unit'))

export async function overviewController(req: Request) {
  await requireAccess('overview', 'reports')
  return ok(await service.overview(await period(req)))
}
export async function productionController(req: Request) {
  await requireAccess('production', 'reports')
  return ok(await service.production(await period(req)))
}
export async function unitCyclesController(req: Request) {
  await requireAccess('production', 'reports')
  return ok(await service.unitCycles(unitParam(req), await period(req)))
}
export async function fuelController(req: Request) {
  await requireAccess('fuel', 'reports')
  return ok(await service.fuel(await period(req)))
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
const atRange = z
  .object({ fromAt: z.iso.datetime({ offset: true }), toAt: z.iso.datetime({ offset: true }) })
  .refine((q) => {
    const days = (Date.parse(q.toAt) - Date.parse(q.fromAt)) / 86_400_000
    return days > 0 && days <= MAX_CUSTOM_DAYS
  }, 'Jam akhir harus sesudah jam awal, maksimal 92 hari')

/** Statistik breakdown: preset biasa, atau rentang tanggal + jam bebas (`fromAt`/`toAt`). */
export async function breakdownStatsController(req: Request) {
  await requireAccess('maintenance', 'reports')
  const sp = new URL(req.url).searchParams
  if (!sp.has('fromAt')) return ok(await service.breakdownStats(await period(req)))
  const q = atRange.parse({ fromAt: sp.get('fromAt'), toAt: sp.get('toAt') })
  const now = await siteNow()
  const from = new Date(q.fromAt)
  const to = new Date(Math.min(Date.parse(q.toAt), now.getTime()))
  return ok(
    await service.breakdownStats({
      preset: 'custom',
      from,
      to: to > from ? to : from,
      label: tr('{0} sampai {1}', fmtDateTime(from), fmtDateTime(to)),
    }),
  )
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

/** Bangun lembar laporan (dipakai pratinjau JSON & export Excel, jadi angkanya sama). */
async function buildReport(
  type: ReportType,
  req: Request,
): Promise<{ title: string; periodLabel: string; sheets: SheetSpec[] }> {
  const p = await period(req)
  const title = REPORT_TITLE[type]
  switch (type) {
    case 'production': {
      const [d, o, fh] = await Promise.all([
        service.production(p),
        service.overview(p),
        service.fleetHourlyReport(p),
      ])
      // satu tabel per material (OB dan Coal dipisah), kolom jam ikut shift terakhir periode
      const perFleet: SheetSpec[] = fh.materials.map((m) => ({
        name: tr('Per fleet {0}', trData(m.name)),
        note: fh.shift
          ? tr('Actual per jam: {0}, rata-rata per shift di periode ini', trData(fh.shift.name))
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
        sheets: [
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
          ...perFleet,
          {
            name: tr('Harian 30 hari'),
            columns: [
              { header: tr('Tanggal'), key: 'day', width: 12 },
              { header: 'Material', key: 'material', width: 12 },
              { header: 'Volume', key: 'volume', numFmt: FMT.int, width: 12 },
              { header: 'Target', key: 'target', numFmt: FMT.int, width: 12 },
              { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
            ],
            rows: d.daily.map((x) => ({ ...x, material: trData(x.materialName) })),
          },
        ],
      }
    }
    case 'ritase': {
      const d = await service.production(p)
      return {
        title,
        periodLabel: p.label,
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
      const d = await service.fuel(p)
      return {
        title,
        periodLabel: p.label,
        sheets: [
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
              { header: 'Fuel ratio', key: 'ratio', numFmt: FMT.dec2, width: 11 },
              { header: 'Target', key: 'target', numFmt: FMT.dec2 },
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
        sheets: [
          {
            name: tr('Kejadian overspeed'),
            columns: [
              { header: tr('Waktu'), key: 'ts', numFmt: FMT.dt, width: 18 },
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: 'Operator', key: 'operatorName', width: 22 },
              { header: tr('Lokasi'), key: 'locationLabel', width: 34 },
              { header: tr('Speed tertinggi'), key: 'maxSpeedKmh', numFmt: FMT.int, width: 15 },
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
      const d = await service.breakdownStats(p)
      const o = await service.overview(p)
      const sheets: SheetSpec[] = [
        {
          name: tr('PA per unit'),
          columns: [
            { header: 'Unit', key: 'unitId', width: 9 },
            { header: tr('Kelas'), key: 'cls', width: 12 },
            { header: 'PA', key: 'pa', numFmt: FMT.pct },
            { header: 'MA', key: 'ma', numFmt: FMT.pct },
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
            { header: 'MA', key: 'ma', numFmt: FMT.pct },
            { header: 'UA', key: 'ua', numFmt: FMT.pct },
            { header: 'EU', key: 'eu', numFmt: FMT.pct },
          ],
          rows: o.timeByClass.map((c) => ({
            cls: labelOf(CLASS_LABEL, c.cls),
            op: hours(c.seconds.operating),
            de: hours(c.seconds.delay),
            sb: hours(c.seconds.standby),
            bd: hours((c.seconds.breakdown ?? 0) + (c.seconds.maintenance ?? 0)),
            pa: c.model.PA,
            ma: c.model.MA,
            ua: c.model.UA,
            eu: c.model.EU,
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
      }
      return { title, periodLabel: p.label, sheets }
    }
    case 'p2h':
      return { title, periodLabel: p.label, sheets: p2hSheets(await service.p2h(p)) }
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
