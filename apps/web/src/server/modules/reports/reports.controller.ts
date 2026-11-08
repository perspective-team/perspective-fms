import 'server-only'
import { unitLabel } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { localized, tr, trData } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { db } from '../../db'
import { Errors, ok, parseJson } from '../../http'
import { publishUi } from '../../ops'
import { siteNow } from '../units/units.controller'
import { buildWorkbook, FMT, type SheetSpec } from './excel'
import { periodQuery, resolvePeriod } from './period'
import * as service from './reports.service'

async function period(req: Request) {
  const q = periodQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
  return resolvePeriod(q, await siteNow())
}
const unitParam = (req: Request) =>
  z
    .string()
    .regex(/^[A-Z]{2}-\d{2,3}$/, tr('Kode unit tidak valid'))
    .parse(new URL(req.url).searchParams.get('unit'))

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
  const id = z
    .string()
    .regex(/^[A-Z]{2}-\d{2,3}$/)
    .parse(rawId)
  return ok(await service.fuelUnitHourly(id, await period(req)))
}
export async function safetyController(req: Request) {
  await requireAccess('safety', 'reports')
  return ok(await service.safety(await period(req)))
}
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
  const at = await siteNow()
  const sql = db()
  const [row] = await sql<{ id: number; unitId: string }[]>`
    UPDATE overspeed_event SET status = ${b.status}, notes = coalesce(${b.notes ?? null}, notes), handled_by = ${user.userId}, handled_at = ${at}
    WHERE id = ${id} RETURNING id, unit_id`
  if (!row) throw Errors.notFound(tr('Event overspeed'))
  if (b.status !== 'acknowledged') {
    const [a] = await sql<{ id: number }[]>`
      UPDATE alert SET status = 'resolved', resolved_at = ${at}, resolved_by = ${user.userId}
      WHERE ref_table = 'overspeed_event' AND ref_id = ${id} AND status IN ('open', 'acknowledged', 'in_progress') RETURNING id`
    if (a) {
      await sql`INSERT INTO alert_activity (alert_id, ts, actor, action, note) VALUES (${a.id}, ${at}, ${user.userId}, 'resolved', ${b.notes ?? (b.status === 'coached' ? 'Sudah dibina' : null)})`
      await publishUi({ type: 'alert_updated', data: { id: a.id, status: 'resolved' } as never })
    }
  }
  return ok({ id, status: b.status })
}

export const REPORT_TYPES = [
  'production',
  'ritase',
  'fuel',
  'overspeed',
  'availability',
  'timemodel',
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
          { header: tr('Model alat muat'), key: 'loaderModel', width: 18 },
          { header: 'Excavator', key: 'loaderUnitId', width: 10 },
          { header: 'Material', key: 'materialCode', width: 9 },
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
              { header: 'Material', key: 'materialCode', width: 10 },
              { header: 'Volume', key: 'volume', numFmt: FMT.int, width: 12 },
              { header: 'Target', key: 'target', numFmt: FMT.int, width: 12 },
              { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
            ],
            rows: d.daily,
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
              { header: 'Excavator', key: 'loaderUnitId', width: 10 },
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
            rows: d.suspects.map((s) => ({ ...s, ts: new Date(s.dumpEndAt) })),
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
              { header: tr('Masuk (L)'), key: 'inL', numFmt: FMT.int, width: 11 },
              { header: tr('Balik (L)'), key: 'outL', numFmt: FMT.int, width: 11 },
              { header: tr('Terbakar (L)'), key: 'usedL', numFmt: FMT.int, width: 12 },
              { header: tr('Hour Meter (HM)'), key: 'engineH', numFmt: FMT.dec1 },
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
              { header: 'Material', key: 'materialCode', width: 10 },
              { header: tr('Produksi'), key: 'volume', numFmt: FMT.int, width: 12 },
              { header: 'Fuel (L)', key: 'liter', numFmt: FMT.int, width: 12 },
              { header: 'Fuel ratio', key: 'ratio', numFmt: FMT.dec2, width: 11 },
              { header: 'Target', key: 'target', numFmt: FMT.dec2 },
            ],
            rows: d.fleets,
          },
          {
            name: tr('Isi ulang'),
            columns: [
              { header: tr('Waktu'), key: 'ts', numFmt: FMT.dt, width: 18 },
              { header: 'Unit', key: 'unitId', width: 9 },
              { header: tr('Isi (L)'), key: 'liters', numFmt: FMT.dec1, width: 10 },
              {
                header: tr('Terbakar flow meter (L)'),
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
            name: tr('Event overspeed'),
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
          rows: d.perUnit,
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
            cls: c.cls,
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
  }
}

export async function reportController(req: Request, rawType: string) {
  await requireAccess('reports')
  const type = z.enum(REPORT_TYPES).parse(rawType)
  const r = await buildReport(type, req)
  const format = new URL(req.url).searchParams.get('format') ?? 'json'
  if (format === 'xlsx') {
    const site = loadSiteConfig().site.name
    const buf = await buildWorkbook(r.title, r.periodLabel, site, r.sheets)
    const name = `${r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  return ok(r)
}
