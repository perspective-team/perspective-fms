import 'server-only'
import { loadModelPayloads } from '@fms/db'
import {
  fleetFigures,
  fmtDateTime,
  nominalPayload,
  type PayloadRow,
  shiftAt,
  siteDate,
  splitWorkingTrucks,
  unitLabel,
} from '@fms/domain'
import type { KpiShift, MaterialUnit, UnitLive } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { z } from 'zod'
import { filterFleetTrucks, matchesText } from '@/components/dispatch/fleet-search'
import { truckBadges } from '@/components/dispatch/truck-badges'
import { type FleetCard, MF_BAND_LABEL } from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { liveOperator } from '@/lib/live/operator'
import { ORDER_STATUS_LABEL, orderText } from '@/lib/orders'
import { ACTIVITY_LABEL, labelOf, STATUS_LABEL } from '@/lib/status'
import { db } from '../../db'
import { fleetSetting } from '../fleets/fleets.service'
import { operators } from '../master/master.repository'
import { buildWorkbook, type Column, FMT, type SheetSpec } from '../reports/excel'
import { initialSnapshot } from '../units/live.service'
import { siteNow } from '../units/units.controller'
import { board } from './dispatch.service'

// Export Excel dua tab halaman Dispatch. Rumus dan pencarian sama dengan kartu di layar.

export const searchParam = z.string().trim().max(100)

type Board = Awaited<ReturnType<typeof board>>
type Fleets = KpiShift['fleets'] | undefined

const unitName = (unit: string) => unitLabel(unit as MaterialUnit)

const placeColumns = (): Column[] => [
  { header: 'Fleet', key: 'name', width: 22 },
  { header: 'Status', key: 'active', width: 11 },
  { header: tr('Front loading'), key: 'loadName', width: 26 },
  { header: tr('Dumping point'), key: 'dumpName', width: 26 },
  { header: 'Material', key: 'materialName', width: 18 },
  { header: tr('Jarak angkut (km)'), key: 'haulKm', numFmt: FMT.dec2, width: 17 },
]
const shiftColumns = (): Column[] => [
  { header: tr('Produksi shift'), key: 'volume', numFmt: FMT.int, width: 15 },
  { header: tr('Satuan'), key: 'unit', width: 9 },
  { header: tr('Ritase shift'), key: 'ritase', numFmt: FMT.int, width: 12 },
]

/** Produksi shift cuma untuk fleet aktif, sama dengan kartu. */
const shiftCells = (f: { id: string; isActive: boolean; materialUnit: string }, kpi: Fleets) => {
  const k = kpi?.find((x) => x.id === f.id)
  return {
    active: f.isActive ? tr('Aktif') : tr('Nonaktif'),
    unit: unitName(f.materialUnit),
    volume: f.isActive ? (k?.volume ?? 0) : null,
    ritase: f.isActive ? (k?.ritase ?? 0) : null,
  }
}

export function boardSheets(p: {
  board: Board
  units: readonly UnitLive[]
  kpi: Fleets
  payloads: readonly PayloadRow[]
  names: ReadonlyMap<string, string>
  q: string
}): SheetSpec[] {
  const { fleets, trucks, orders } = p.board
  const live = new Map(p.units.map((u) => [u.id, u]))
  const dayShift = shiftAt(new Date(p.board.now)).code === 'DS'
  type Truck = (typeof trucks)[number]
  const operatorOf = (t: Truck) =>
    liveOperator({
      loggedIn: live.get(t.id)?.loggedIn,
      operatorId: live.get(t.id)?.operatorId,
      names: p.names,
      rosterName: dayShift ? t.crewAName : t.crewBName,
    })
  const fields = (t: Truck) => [t.id, operatorOf(t).name]
  const inFleet = (id: string | null) => trucks.filter((t) => t.fleetId === id)

  const shown = [...fleets.filter((f) => f.isActive), ...fleets.filter((f) => !f.isActive)].flatMap((f) => {
    const hit = filterFleetTrucks(
      p.q,
      [f.id, f.name, f.materialName, f.loadName, f.dumpName, f.pitName],
      inFleet(f.id),
      fields,
    )
    return hit ? [{ f, hit }] : []
  })

  const fleetRow = (f: (typeof fleets)[number]) => {
    const all = inFleet(f.id)
    const { working, out } = splitWorkingTrucks(
      all.map((t) => t.id),
      (id) => live.get(id)?.st,
    )
    const fig = fleetFigures({
      trucks: working.length,
      loadMin: Number(f.calibration.load_min),
      cycleMinNoQueue: Number(f.calibration.cycle_time_min_no_queue),
      payload: nominalPayload(p.payloads, String(f.calibration.truck_model), f.materialCode).payload,
    })
    const k = p.kpi?.find((x) => x.id === f.id)
    return {
      ...f,
      ...shiftCells(f, p.kpi),
      trucks: all.length,
      out: out.join(', '),
      mf: f.isActive ? fig.mf : null,
      band: f.isActive ? MF_BAND_LABEL(fig.mf) : null,
      queue: f.isActive ? (k && k.ritase >= 3 ? k.queueMin : fig.queueMin) : null,
    }
  }

  const truckRow = (t: Truck, f: (typeof fleets)[number] | null) => {
    const u = live.get(t.id)
    const st = u?.st ?? 'offline'
    const operator = operatorOf(t)
    const payload = f ? nominalPayload(p.payloads, t.modelId, f.materialCode).payload : 0
    const order = orders.find(
      (o) => o.unitId === t.id && ['sent', 'acknowledged', 'in_progress'].includes(o.status),
    )
    const badges = truckBadges({ session: t.session, fleetId: t.fleetId, st, rs: u?.rs })
    return {
      fleet: f?.name ?? tr('Tanpa fleet'),
      id: t.id,
      operator: operator.name,
      source: operator.name ? (operator.scheduled ? tr('Terjadwal') : 'Login') : null,
      status: STATUS_LABEL[st],
      activity: u?.act && (st === 'operating' || st === 'delay') ? ACTIVITY_LABEL[u.act] : null,
      load: u?.ld ? tr('Bermuatan') : tr('Kosong'),
      rit: u?.rit ?? 0,
      volume: payload ? (u?.rit ?? 0) * payload : null,
      unit: payload && f ? unitName(f.materialUnit) : null,
      order: order ? labelOf(ORDER_STATUS_LABEL, order.status) : null,
      note: badges.map((b) => (b === 'ready' ? tr('Siap') : tr('Belum diterima'))).join(', '),
    }
  }

  const fleetName = (id: string) => fleets.find((f) => f.id === id)?.name ?? id
  return [
    {
      name: 'Fleet',
      columns: [
        ...placeColumns(),
        { header: 'Pit', key: 'pitName', width: 16 },
        { header: tr('Jumlah truk'), key: 'trucks', numFmt: FMT.int, width: 12 },
        { header: tr('Truk breakdown'), key: 'out', width: 20 },
        { header: 'MF', key: 'mf', numFmt: FMT.dec2, width: 8 },
        { header: tr('Keterangan MF'), key: 'band', width: 18 },
        { header: tr('Antre (menit per rit)'), key: 'queue', numFmt: FMT.dec1, width: 20 },
        ...shiftColumns(),
      ],
      rows: shown.map(({ f }) => fleetRow(f)),
    },
    {
      name: tr('Truk'),
      note: tr('Produksi perkiraan: ritase dikali muatan per model truk.'),
      columns: [
        { header: 'Fleet', key: 'fleet', width: 22 },
        { header: 'Unit', key: 'id', width: 10 },
        { header: 'Operator', key: 'operator', width: 24 },
        { header: tr('Sumber operator'), key: 'source', width: 16 },
        { header: 'Status', key: 'status', width: 13 },
        { header: tr('Aktivitas'), key: 'activity', width: 15 },
        { header: tr('Muatan'), key: 'load', width: 12 },
        { header: tr('Ritase'), key: 'rit', numFmt: FMT.int, width: 9 },
        { header: tr('Produksi'), key: 'volume', numFmt: FMT.int, width: 12 },
        { header: tr('Satuan'), key: 'unit', width: 9 },
        { header: tr('Perintah'), key: 'order', width: 13 },
        { header: tr('Keterangan'), key: 'note', width: 18 },
      ],
      rows: [
        ...shown.flatMap(({ f, hit }) => hit.map((t) => truckRow(t, f))),
        ...inFleet(null)
          .filter((t) => matchesText(p.q, fields(t)))
          .map((t) => truckRow(t, null)),
      ],
    },
    {
      name: tr('Status perintah'),
      note: tr(
        'Perintah yang masih berjalan dan maksimal 60 yang selesai dalam 2 jam terakhir. Kotak cari tidak ikut.',
      ),
      columns: [
        { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 },
        { header: 'Unit', key: 'unitId', width: 10 },
        { header: tr('Perintah'), key: 'text', width: 60 },
        { header: 'Status', key: 'state', width: 13 },
        { header: tr('Respon (detik)'), key: 'response', numFmt: FMT.int, width: 15 },
      ],
      rows: orders.map((o) => ({
        unitId: o.unitId,
        at: new Date(o.createdAt),
        text: orderText(o, fleetName),
        state: labelOf(ORDER_STATUS_LABEL, o.status),
        response: o.acknowledgedAt
          ? Math.max(0, (Date.parse(o.acknowledgedAt) - Date.parse(o.createdAt)) / 1000)
          : null,
      })),
    },
  ]
}

export function settingSheet(p: {
  fleets: readonly FleetCard[]
  kpi: Fleets
  payloads: readonly PayloadRow[]
  q: string
}): SheetSpec {
  return {
    name: tr('Setting fleet'),
    columns: [
      { header: 'ID', key: 'id', width: 10 },
      ...placeColumns(),
      { header: tr('Waktu muat per truk (menit)'), key: 'loadMin', numFmt: FMT.dec1, width: 26 },
      { header: tr('Jumlah truk'), key: 'count', numFmt: FMT.int, width: 12 },
      { header: tr('Muatan per rit'), key: 'payload', numFmt: FMT.dec1, width: 15 },
      ...shiftColumns(),
      { header: tr('MF rencana'), key: 'mf', numFmt: FMT.dec2, width: 12 },
      { header: tr('Keterangan MF'), key: 'band', width: 18 },
      { header: tr('Truk'), key: 'truckList', width: 60 },
    ],
    // tanpa kode truk, sama dengan pencarian tab ini di layar
    rows: p.fleets
      .filter((f) => matchesText(p.q, [f.id, f.name, f.materialName, f.loadName, f.dumpName]))
      .map((f) => ({
        ...f,
        ...shiftCells(f, p.kpi),
        loadMin: f.calibration.load_min,
        count: f.truckIds.length,
        payload: nominalPayload(p.payloads, f.calibration.truck_model, f.materialCode).payload || null,
        mf: f.isActive ? f.mfPlan : null,
        band: f.isActive ? MF_BAND_LABEL(f.mfPlan) : null,
        truckList: f.truckIds.join(', '),
      })),
  }
}

const book = (title: string, now: Date, sheets: SheetSpec[]) =>
  buildWorkbook(title, fmtDateTime(now), loadSiteConfig().site.name, sheets)

export async function exportBoard(q: string) {
  const [data, snap, payloads, ops] = await Promise.all([
    board(),
    initialSnapshot(),
    loadModelPayloads(db()),
    operators(),
  ])
  const now = new Date(data.now)
  const sheets = boardSheets({
    board: data,
    units: snap.units,
    kpi: snap.kpi?.fleets,
    payloads,
    names: new Map(ops.map((o) => [o.id, o.name])),
    q,
  })
  return { file: await book('Dispatch', now, sheets), filename: `dispatch-${siteDate(now)}.xlsx` }
}

export async function exportFleetSetting(q: string) {
  const [data, snap, payloads, now] = await Promise.all([
    fleetSetting(),
    initialSnapshot(),
    loadModelPayloads(db()),
    siteNow(),
  ])
  const sheet = settingSheet({ fleets: data.fleets, kpi: snap.kpi?.fleets, payloads, q })
  return { file: await book('Dispatch', now, [sheet]), filename: `setting-fleet-${siteDate(now)}.xlsx` }
}
