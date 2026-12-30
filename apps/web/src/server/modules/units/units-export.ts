import 'server-only'
import { shiftAt } from '@fms/domain'
import { isLoader, UNIT_ID_RE, type UnitLive } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { z } from 'zod'
import { tr, trData } from '@/lib/i18n'
import { reasonText, STATUS_LABEL } from '@/lib/status'
import { delayCodes, operators } from '../master/master.repository'
import { buildWorkbook, type Column, FMT } from '../reports/excel'
import { initialSnapshot } from './live.service'
import { resolveUnitPeriod } from './unit-period'
import { listUnits, type UnitRow } from './units.repository'
import { type UnitSummaryRow, unitsShiftSummary } from './units.service'

export const idSchema = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')

/** `?ids=DT-101,DT-102`: 1 sampai 500 kode unit valid (alamat tetap di bawah batas 8 KB proxy untuk kode biasa). */
export const exportIdsSchema = z
  .string()
  .transform((s) => s.split(','))
  .pipe(z.array(idSchema).min(1).max(500))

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

/** Excel daftar unit untuk shift berjalan: master + snapshot live + ringkasan shift. */
export async function exportUnits(
  ids: string[],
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
  const rows = buildExportRows({
    ids,
    master,
    live: snap.units,
    summary,
    operatorName: new Map(ops.map((o) => [o.id, o.name])),
    reasonName: new Map(codes.map((c) => [c.code, trData(c.name)])),
    can,
  })
  const file = await buildWorkbook(tr('Daftar unit'), label, loadSiteConfig().site.name, [
    { name: tr('Unit'), columns: exportColumns(can), rows },
  ])
  return { file, filename: `unit-${shift.shiftDate}-${shift.code}.xlsx` }
}
