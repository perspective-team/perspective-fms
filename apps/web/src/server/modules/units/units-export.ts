import 'server-only'
import { shiftAt } from '@fms/domain'
import { isLoader, UNIT_ID_RE, type UnitLive } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { z } from 'zod'
import { tr, trData } from '@/lib/i18n'
import { reasonText, STATUS_LABEL } from '@/lib/status'
import { CLASS_CHIPS, orderUnits, SORT_KEYS, STATUS_BOXES, unitListRows } from '@/lib/units'
import { delayCodes, operators } from '../master/master.repository'
import { buildWorkbook, type Column, FMT } from '../reports/excel'
import { initialSnapshot } from './live.service'
import { resolveUnitPeriod } from './unit-period'
import { listUnits, type UnitRow } from './units.repository'
import { type UnitSummaryRow, unitsShiftSummary } from './units.service'

export const idSchema = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')

/** Pencarian, saringan, dan urutan halaman Unit. */
export const unitExportQuery = z.object({
  q: z.string().trim().max(100).default(''),
  cls: z.enum(CLASS_CHIPS).default('all'),
  fleet: z.string().max(40).nullable().default(null),
  box: z.enum(STATUS_BOXES).nullable().default(null),
  stopped: z
    .literal('1')
    .optional()
    .transform((v) => v === '1'),
  sort: z.enum(SORT_KEYS).default('id'),
  dir: z.enum(['asc', 'desc']).default('asc'),
})

type Can = { production: boolean; fuel: boolean }

/** Kolom sama dengan tabel daftar unit; Produksi dan Fuel hilang tanpa haknya. */
export function exportColumns(can: Can): Column[] {
  return [
    { header: tr('Unit'), key: 'unit', width: 10 },
    { header: tr('Model'), key: 'model', width: 22 },
    { header: tr('Status'), key: 'status', width: 13 },
    { header: tr('Alasan'), key: 'reason', width: 28 },
    { header: tr('Operator'), key: 'operator', width: 24 },
    { header: tr('Fleet'), key: 'fleet', width: 10 },
    { header: tr('Rit'), key: 'rit', numFmt: FMT.int, width: 8 },
    ...(can.production
      ? [
          { header: tr('Produksi'), key: 'volume', numFmt: FMT.int, width: 12 },
          { header: tr('Satuan'), key: 'materialUnit', width: 9 },
        ]
      : []),
    { header: tr('HM'), key: 'hm', numFmt: FMT.dec1, width: 11 },
    ...(can.fuel ? [{ header: tr('Fuel shift (L)'), key: 'fuelUsedL', numFmt: FMT.int, width: 14 }] : []),
  ]
}

/** Baris Excel: urutan ikut `ids`, id tak dikenal dilewati. */
export function buildExportRows(p: {
  ids: readonly string[]
  master: UnitRow[]
  live: UnitLive[]
  summary: UnitSummaryRow[]
  operatorName: Map<string, string>
  reasonName: Map<string, string>
  can: Can
}): Record<string, unknown>[] {
  const master = new Map(p.master.map((u) => [u.id, u]))
  const live = new Map(p.live.map((u) => [u.id, u]))
  const summary = new Map(p.summary.map((s) => [s.unitId, s]))
  return p.ids.flatMap((id) => {
    const m = master.get(id)
    if (!m) return []
    const l = live.get(id)
    const s = summary.get(id)
    return [
      {
        unit: id,
        model: `${m.brand} ${m.model}`,
        status: STATUS_LABEL[l?.st ?? 'offline'],
        reason: reasonText(l?.rs, l?.rs ? (p.reasonName.get(l.rs) ?? null) : null),
        operator: l?.loggedIn && l.operatorId ? (p.operatorName.get(l.operatorId) ?? l.operatorId) : null,
        fleet: m.fleetId,
        rit: isLoader(m.cls) ? null : (l?.rit ?? null),
        ...(p.can.production ? { volume: s?.volume ?? null, materialUnit: s?.materialUnit ?? null } : {}),
        hm: l?.hm ?? s?.hmLast ?? null,
        ...(p.can.fuel ? { fuelUsedL: s?.fuelUsedL ?? null } : {}),
      },
    ]
  })
}

/**
 * Excel daftar unit untuk shift berjalan: master + snapshot live + ringkasan shift. Disaring di server, jadi jumlah
 * unit tidak dibatasi panjang alamat.
 */
export async function exportUnits(
  { sort, dir, ...filters }: z.infer<typeof unitExportQuery>,
  now: Date,
  can: Can,
): Promise<{ file: Buffer; filename: string }> {
  const { from, to, label } = resolveUnitPeriod({ period: 'shift' }, now)
  const shift = shiftAt(now)
  const [master, snap, summary, codes, ops] = await Promise.all([
    listUnits(),
    initialSnapshot(),
    unitsShiftSummary({ from, to }, can),
    delayCodes(),
    operators(),
  ])
  const operatorName = new Map(ops.map((o) => [o.id, o.name]))
  const live = new Map(snap.units.map((u) => [u.id, u]))
  const list = unitListRows(
    master,
    (id) => live.get(id),
    new Map(summary.map((s) => [s.unitId, s])),
    operatorName,
  )
  const rows = buildExportRows({
    ids: orderUnits(list, filters, { key: sort, dir }),
    master,
    live: snap.units,
    summary,
    operatorName,
    reasonName: new Map(codes.map((c) => [c.code, trData(c.name)])),
    can,
  })
  const file = await buildWorkbook(tr('Daftar unit'), label, loadSiteConfig().site.name, [
    { name: tr('Unit'), columns: exportColumns(can), rows },
  ])
  return { file, filename: `unit-${shift.shiftDate}-${shift.code}.xlsx` }
}
