import 'server-only'
import { fmtDate, fmtDateTime, fmtTime, shiftByDate, unitLabel } from '@fms/domain'
import { isHauler, type MaterialUnit } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import {
  type CutoverData,
  historyRows,
  loginRows,
  type StateInterval,
  stateSource,
  tripStatus,
  unitRows,
} from '@/lib/cutover'
import { tr, trData } from '@/lib/i18n'
import { CLASS_LABEL, STATUS_LABEL } from '@/lib/status'
import { delayCodes, geofencesDetail, operators } from '../master/master.repository'
import { buildWorkbook, type Column, FMT, type SheetSpec } from '../reports/excel'
import { siteNow } from '../units/units.controller'
import * as repo from './cutover.repository'
import type { ShiftKey } from './cutover.schema'
import { overview } from './cutover.service'

/** Bentuk yang sama dengan yang diterima layar (tanggal jadi teks), supaya hitungan `lib/cutover` dipakai bersama. */
const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T
const date = (iso: string | null) => (iso ? new Date(iso) : null)
const hours = (s: number) => s / 3600

/** Satu sheet per tab, seluruh shift. Produksi satu kolom per satuan supaya bisa dijumlahkan. */
export function cutoverSheets(
  d: CutoverData,
  states: readonly StateInterval[],
  names: ReadonlyMap<string, string>,
  note: string,
): SheetSpec[] {
  const units = [...new Set(d.trips.map((t) => t.materialUnit))].sort()
  const volumeCols: Column[] = units.map((u) => ({
    header: tr('Produksi ({0})', unitLabel(u as MaterialUnit)),
    key: `volume:${u}`,
    numFmt: FMT.dec1,
  }))
  const volumes = (by: ReadonlyMap<string, number>) =>
    Object.fromEntries(units.map((u) => [`volume:${u}`, by.get(u) ?? 0]))
  return [
    {
      name: tr('Per unit'),
      note,
      columns: [
        { header: tr('Unit'), key: 'unitId', width: 12 },
        { header: tr('Jenis unit'), key: 'cls', width: 18 },
        { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
        { header: tr('Tidak dihitung'), key: 'suspect', numFmt: FMT.int },
        ...volumeCols,
        { header: 'Fuel (L)', key: 'fuelL', numFmt: FMT.dec1 },
        { header: tr('Operasi (jam)'), key: 'operating', numFmt: FMT.dec2 },
        { header: tr('Standby dan delay (jam)'), key: 'idle', numFmt: FMT.dec2 },
        { header: tr('Breakdown (jam)'), key: 'breakdown', numFmt: FMT.dec2 },
      ],
      rows: unitRows(d).map((u) => ({
        unitId: u.unitId,
        cls: CLASS_LABEL[u.cls] ?? u.cls,
        // ritase dan produksi cuma milik pengangkut: kosong, bukan 0
        ...(isHauler(u.cls) ? { ritase: u.ritase, suspect: u.suspect, ...volumes(u.volumeBy) } : {}),
        fuelL: u.fuelL,
        operating: hours(u.operatingS),
        idle: hours(u.idleS),
        breakdown: hours(u.breakdownS),
      })),
    },
    {
      name: tr('Ritase per login'),
      note,
      columns: [
        { header: tr('Operator'), key: 'operator', width: 28 },
        { header: tr('Unit'), key: 'unitId', width: 12 },
        { header: tr('Login'), key: 'loginAt', numFmt: FMT.dt, width: 18 },
        { header: tr('Logout'), key: 'logoutAt', numFmt: FMT.dt, width: 18 },
        { header: tr('Ritase'), key: 'ritase', numFmt: FMT.int },
        ...volumeCols,
        { header: tr('HM awal'), key: 'hmLogin', numFmt: FMT.dec1 },
        { header: tr('HM akhir'), key: 'hmLogout', numFmt: FMT.dec1 },
        { header: tr('Keterangan'), key: 'info', width: 26 },
      ],
      rows: loginRows(d).map((r) => ({
        operator: r.operatorName || tr('Tanpa operator'),
        unitId: r.unitId,
        loginAt: date(r.loginAt),
        logoutAt: date(r.logoutAt),
        ritase: r.ritase,
        ...volumes(r.volumeBy),
        hmLogin: r.hmLogin,
        hmLogout: r.hmLogout,
        info: r.session ? (r.logoutAt ? null : tr('Masih login')) : tr('Tidak login di shift ini'),
      })),
    },
    {
      name: tr('Semua ritase'),
      note,
      columns: [
        { header: tr('Jam buang'), key: 'at', numFmt: FMT.dt, width: 18 },
        { header: tr('Unit'), key: 'unitId', width: 12 },
        { header: tr('Operator'), key: 'operator', width: 28 },
        { header: tr('Material'), key: 'material', width: 20 },
        { header: 'Payload', key: 'payload', numFmt: FMT.dec1 },
        { header: tr('Satuan'), key: 'unit' },
        { header: tr('Front loading'), key: 'load', width: 24 },
        { header: tr('Dumping'), key: 'dump', width: 24 },
        { header: tr('Status ritase'), key: 'status', width: 22 },
        { header: tr('Keterangan'), key: 'reason', width: 34 },
      ],
      rows: d.trips.map((t) => {
        const { label, reason } = tripStatus(t)
        return {
          at: date(t.dumpEndAt),
          unitId: t.unitId,
          operator: t.operatorName,
          material: t.materialName,
          payload: t.payload,
          unit: unitLabel(t.materialUnit as MaterialUnit),
          load: t.loadName,
          dump: t.dumpName,
          status: label,
          reason,
        }
      }),
    },
    {
      name: tr('Riwayat status'),
      note,
      columns: [
        { header: tr('Unit'), key: 'unitId', width: 12 },
        { header: tr('Mulai'), key: 'start', numFmt: FMT.dt, width: 18 },
        { header: tr('Selesai'), key: 'end', numFmt: FMT.dt, width: 18 },
        { header: tr('Lama (menit)'), key: 'minutes', numFmt: FMT.dec1 },
        { header: tr('Status'), key: 'status', width: 16 },
        { header: tr('Alasan'), key: 'reason', width: 28 },
        { header: tr('Operator'), key: 'operator', width: 28 },
        { header: tr('Sumber'), key: 'source', width: 22 },
      ],
      rows: states.map((s) => ({
        unitId: s.unitId,
        start: date(s.startedAt),
        end: date(s.endedAt),
        minutes: s.endedAt ? (Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60_000 : null,
        status: STATUS_LABEL[s.status],
        reason: s.reasonCode ? (names.get(s.reasonCode) ?? s.reasonCode) : null,
        operator: s.operatorName,
        source: stateSource(s.source),
      })),
    },
    {
      name: tr('Riwayat koreksi'),
      note,
      columns: [
        { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 },
        { header: tr('Oleh'), key: 'actor', width: 22 },
        { header: tr('Perubahan'), key: 'label', width: 26 },
        { header: tr('Unit'), key: 'unitId', width: 12 },
        { header: tr('Sebelum'), key: 'from', width: 44 },
        { header: tr('Sesudah'), key: 'to', width: 44 },
        { header: tr('Alasan'), key: 'reason', width: 36 },
      ],
      rows: historyRows(d.history, names).map((c) => ({ ...c, at: date(c.at) })),
    },
  ]
}

/** Excel Koreksi & tutup shift: isi semua tab untuk satu shift. */
export async function exportCutover(key: ShiftKey) {
  // paling dulu: shift yang tidak ada atau belum mulai ditolak di sini
  const data = await overview(key)
  const [states, closes, people, areas, codes, now] = await Promise.all([
    repo.states(key),
    repo.closesSince(key.shiftDate),
    operators(),
    geofencesDetail(),
    delayCodes(),
    siteNow(),
  ])
  const shift = shiftByDate(key.shiftDate, key.shiftCode)
  const closed = closes.find((c) => c.shiftDate === key.shiftDate && c.shiftCode === key.shiftCode)
  const names = new Map([
    ...people.map((o) => [o.id, o.name] as const),
    ...areas.map((a) => [a.id, a.name] as const),
    ...codes.map((c) => [c.code, trData(c.name)] as const),
  ])
  const note = closed
    ? tr('Ditutup {0} oleh {1}', fmtDateTime(closed.closedAt), closed.closedBy)
    : shift.end <= now
      ? tr('Selesai, belum ditutup')
      : tr('Masih berjalan sampai {0}', fmtTime(shift.end))
  const file = await buildWorkbook(
    tr('Koreksi & tutup shift'),
    `${fmtDate(key.shiftDate)}, ${tr(shift.name)}`,
    loadSiteConfig().site.name,
    cutoverSheets(json<CutoverData>(data), json<StateInterval[]>(states), names, note),
  )
  return { file, filename: `koreksi-shift-${key.shiftDate}-${key.shiftCode}.xlsx` }
}
