/**
 * Dispatch di worker: efek perintah yang diterima operator (assignment fleet), penyelesaian perintah,
 * dan saran dispatch otomatis berbasis match factor (docs/03-domain-mining.md bagian 5).
 */
import type { Db } from '@fms/db'
import { insertAlert } from '@fms/db'
import {
  arrivedAt,
  type CycleRecord,
  type FleetSnapshot,
  fmtNumber,
  isOutOfService,
  splitWorkingTrucks,
  suggestRebalance,
  unitLabel,
  type XY,
} from '@fms/domain'
import { isHauler, type UiEvent, type UnitStatus } from '@fms/shared'
import { type Ctx, type FleetInfo, payloadFor, type UnitInfo } from './context'
import type { DbWriter } from './writer'

type Publish = (ev: UiEvent, unitId?: string) => void

/** Tujuan perintah di kolom `dispatch_order.target` (JSON, key tidak diubah ke camelCase oleh client). */
type OrderTarget = {
  nodeId?: string
  lon?: number
  lat?: number
  routeId?: string
  label?: string
  /** next_dump/dump_now: area buang tujuan */
  dumpGeofenceId?: string
}

/** next_dump/next_load yang sudah diterima dan menunggu muat selesai / buang selesai berikutnya. */
type Deferred = {
  orderId: number
  kind: 'next_dump' | 'next_load'
  /** jam terima (ms): pemicu harus terjadi sesudah ini */
  ackTs: number
  fleetId: string | null
  dumpGeofenceId: string | null
  createdBy: string | null
}

export type OrderRow = {
  id: number
  unitId: string
  kind: string
  fleetId: string | null
  status: string
  target: OrderTarget | null
  createdBy: string | null
  createdAt: Date
  acknowledgedAt: Date | null
  completedAt: Date | null
  suggestionId: number | null
}

const ORDER_COLS = `id, unit_id, kind, fleet_id, status, target, created_by, created_at, acknowledged_at, completed_at, suggestion_id`

/** Perintah yang selesai begitu diterima (juga `assign_fleet` tanpa fleet); `go_to`/`follow_route` selesai saat tiba, `assign_fleet` saat ritase pertama. */
const DONE_ON_ACK = ['standby', 'resume']
const ARRIVAL_KINDS = ['go_to', 'follow_route']
/** Pindah fleet saat diterima, selesai di ritase pertama di fleet baru (Loading langsung = pindah fleet). */
const ASSIGN_KINDS = ['assign_fleet', 'load_now']
/** Perintah yang berakhir begitu truk pindah fleet: penugasan baru memakai titik buang fleet. */
const FLEET_MOVE_ENDS = [...ASSIGN_KINDS, 'dump_now']

function orderEvent(o: OrderRow) {
  return {
    id: o.id,
    unitId: o.unitId,
    kind: o.kind,
    fleetId: o.fleetId,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    acknowledgedAt: o.acknowledgedAt?.toISOString() ?? null,
    completedAt: o.completedAt?.toISOString() ?? null,
  }
}

export class Dispatch {
  /** perintah pindah fleet yang menunggu ritase pertama di fleet baru */
  private pendingAssign = new Map<string, { orderId: number; fleetId: string | null }>()
  /** perintah `go_to`/`follow_route` yang menunggu unit tiba di tujuan (satu per unit) */
  private pendingArrival = new Map<string, { orderId: number; target: XY }>()
  /** perintah terakhir yang diterima per unit (diisi sinkron saat ack), supaya perintah lama tidak dipantau */
  private lastAcked = new Map<string, number>()
  /** next_dump/next_load yang menunggu momennya (satu per unit, perintah terbaru menang) */
  private deferred = new Map<string, Deferred>()
  /** dump_now yang menunggu muatannya dibuang */
  private dumpNow = new Map<string, { orderId: number; geofenceId: string; ackTs: number }>()
  /**
   * Muatan terakhir per unit dari telemetri (undefined = belum tahu, mis. sesudah restart): `loaded` ikut sensor kalau
   * ada, `front` cuma dari area muat, `since` = jam (ms) terakhir kosong jadi bermuatan
   */
  private lastLoaded = new Map<string, { loaded: boolean; front: boolean; since: number }>()
  private lastEval = 0

  constructor(
    private readonly ctx: Ctx,
    private readonly sql: Db,
    private readonly writer: DbWriter,
    private readonly publish: Publish,
    /** status live unit (processor); breakdown/maintenance tidak dihitung di saran */
    private readonly statusOf: (unitId: string) => UnitStatus | undefined = () => undefined,
  ) {}

  async init() {
    const rows = await this.sql<OrderRow[]>`
      SELECT ${this.sql.unsafe(ORDER_COLS)} FROM dispatch_order
      WHERE kind IN ${this.sql(ASSIGN_KINDS)} AND status IN ('acknowledged', 'in_progress')
      ORDER BY id`
    for (const o of rows) this.pendingAssign.set(o.unitId, { orderId: o.id, fleetId: o.fleetId })

    // Assign yang sudah diterima dan belum berlaku (restart worker di tengah siklus): terbaru per unit. dump_now
    // tetap jalan di samping next_dump/next_load, jadi dibaca sendiri
    const waiting = await this.sql<OrderRow[]>`
      SELECT DISTINCT ON (unit_id, kind = 'dump_now') ${this.sql.unsafe(ORDER_COLS)} FROM dispatch_order
      WHERE kind IN ('next_dump', 'next_load', 'dump_now') AND status = 'in_progress'
      ORDER BY unit_id, kind = 'dump_now', created_at DESC, id DESC`
    for (const o of waiting) this.track(o, o.acknowledgedAt?.getTime() ?? o.createdAt.getTime())

    // pantauan tiba: per unit, perintah terakhir yang diterima, kalau itu go_to/follow_route yang belum selesai
    const last = await this.sql<OrderRow[]>`
      SELECT DISTINCT ON (unit_id) ${this.sql.unsafe(ORDER_COLS)} FROM dispatch_order
      WHERE acknowledged_at IS NOT NULL
      ORDER BY unit_id, acknowledged_at DESC, id DESC`
    for (const o of last) {
      if (!ARRIVAL_KINDS.includes(o.kind) || !['acknowledged', 'in_progress'].includes(o.status)) continue
      const target = this.targetXY(o.target)
      if (target) this.trackArrival(o.unitId, o.id, target)
    }
  }

  /** Titik tujuan perintah: simpul jalan, kalau tidak ada koordinat lon/lat. Null = tidak bisa dipantau. */
  private targetXY(t: OrderTarget | null): XY | null {
    if (t?.nodeId) return this.ctx.nodes.get(t.nodeId) ?? null
    if (typeof t?.lon === 'number' && typeof t?.lat === 'number') return this.ctx.proj.toXY(t.lon, t.lat)
    return null
  }

  /** Operator menekan "Terima" (tablet asli atau operator tiruan). */
  onOrderAcked(orderId: number, unitId: string, ts: number, operatorId: string | null = null) {
    // perintah baru menggantikan pantauan tiba perintah sebelumnya (langsung, sebelum telemetri berikutnya)
    this.pendingArrival.delete(unitId)
    this.lastAcked.set(unitId, orderId)
    this.writer.enqueue('order-ack', async (sql) => {
      const at = new Date(ts)
      // perintah + penugasan sekaligus: batas hauler di web membaca truk ini di salah satunya, tidak pernah di luar keduanya
      const o = await sql.begin(async (t) => {
        const tx = t as unknown as Db
        const onAck = tx`(kind IN ${tx(DONE_ON_ACK)} OR (kind = 'assign_fleet' AND fleet_id IS NULL))`
        const [row] = await tx<OrderRow[]>`
          UPDATE dispatch_order
          SET acknowledged_at = coalesce(acknowledged_at, ${at}),
              status = CASE WHEN ${onAck} THEN 'completed' ELSE 'in_progress' END,
              completed_at = CASE WHEN ${onAck} THEN ${at} ELSE completed_at END
          WHERE id = ${orderId} AND unit_id = ${unitId} AND status = 'sent'
          RETURNING ${tx.unsafe(ORDER_COLS)}`
        if (!row) return null
        if (ASSIGN_KINDS.includes(row.kind)) {
          await tx`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${unitId} AND ended_at IS NULL`
          await tx`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, assigned_by, reason, acknowledged_at, acknowledged_by)
                    VALUES (${unitId}, ${row.fleetId}, ${at}, ${row.createdBy}, ${`Perintah dispatch #${row.id}`}, ${at}, ${operatorId})`
        }
        // Dumping langsung: titik buang khusus berlaku untuk muatan sekarang (dihapus lagi di onDumped)
        if (row.kind === 'dump_now' && row.target?.dumpGeofenceId)
          await tx`UPDATE fleet_assignment SET dump_geofence_id = ${row.target.dumpGeofenceId}
                    WHERE unit_id = ${unitId} AND ended_at IS NULL`
        // perintah apa pun mengganti tujuan lama dan perintah sejenis (isi BBM dua kali = satu kali jalan). Pindah
        // fleet dan titik buang khusus juga berakhir di pindah fleet lain; Ke Workshop dan Isi BBM tidak pernah
        const fleetMove = ASSIGN_KINDS.includes(row.kind) ? FLEET_MOVE_ENDS : []
        await this.closeReplaced(tx, row, [...ARRIVAL_KINDS, row.kind, ...fleetMove], at)
        return row
      })
      if (!o) return
      if (ASSIGN_KINDS.includes(o.kind)) {
        this.setFleet(unitId, o.fleetId)
        if (o.fleetId) this.pendingAssign.set(unitId, { orderId: o.id, fleetId: o.fleetId })
      }
      if (o.kind === 'dump_now' && o.target?.dumpGeofenceId) {
        const info = this.ctx.units.get(unitId)
        if (info) info.dumpGeofenceId = o.target.dumpGeofenceId
      }
      this.track(o, ts)
      if (ARRIVAL_KINDS.includes(o.kind) && this.lastAcked.get(unitId) === o.id) {
        const target = this.targetXY(o.target)
        if (target) this.trackArrival(unitId, o.id, target)
      }
      this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
    })
  }

  /**
   * Tutup perintah unit yang sudah diterima dan digantikan `by`, supaya tidak `in_progress` selamanya. Pindah fleet
   * sudah terjadi saat diterima, jadi selesai; yang lain belum terlaksana, jadi dibatalkan. Tidak diumumkan: tablet cuma
   * menyimpan perintah yang belum diterima, popup soal perintah lama membingungkan operator.
   */
  private async closeReplaced(tx: Db, by: { id: number; unitId: string }, kinds: string[], at: Date) {
    const moved = tx`kind IN ${tx(ASSIGN_KINDS)}`
    await tx`
      UPDATE dispatch_order
      SET status = CASE WHEN ${moved} THEN 'completed' ELSE 'cancelled' END,
          completed_at = CASE WHEN ${moved} THEN ${at} ELSE completed_at END
      WHERE unit_id = ${by.unitId} AND id < ${by.id} AND kind IN ${tx(kinds)}
        AND status IN ('acknowledged', 'in_progress')`
  }

  /** Pantau kedatangan unit di tujuan perintah. */
  trackArrival(unitId: string, orderId: number, target: XY) {
    this.pendingArrival.set(unitId, { orderId, target })
  }

  /** Posisi baru unit: kalau sudah tiba di tujuan perintah yang dipantau, perintah selesai (true). */
  onPosition(unitId: string, pos: XY, spdKmh: number, ts: number): boolean {
    const p = this.pendingArrival.get(unitId)
    if (!p || !arrivedAt({ pos, target: p.target, spdKmh })) return false
    this.pendingArrival.delete(unitId)
    this.complete(p.orderId, unitId, ts)
    return true
  }

  /** Ritase valid tercatat (sesudah `onDumped`): perintah pindah fleet selesai kalau ritasenya di fleet baru. */
  onCycle(unitId: string, fleetId: string | null, ts: number) {
    const p = this.pendingAssign.get(unitId)
    if (p && p.fleetId === fleetId) {
      this.pendingAssign.delete(unitId)
      this.complete(p.orderId, unitId, ts)
    }
    // Next to load: buang selesai sesudah diterima, truk pindah ke excavator baru. Muatan Dumping langsung yang
    // belum dibuang harus dibuang dulu
    const d = this.deferred.get(unitId)
    if (d?.kind === 'next_load' && ts > d.ackTs && !this.activeDumpNow(unitId)) {
      this.deferred.delete(unitId)
      this.applyNextLoad(unitId, d, ts)
    }
  }

  /** Dumping langsung yang titik buangnya sedang berlaku untuk muatan sekarang. */
  private activeDumpNow(unitId: string) {
    const n = this.dumpNow.get(unitId)
    return n && n.geofenceId === this.ctx.units.get(unitId)?.dumpGeofenceId ? n : undefined
  }

  /**
   * Ritase tercatat, valid atau tidak: titik buang khusus (Next to dump / Dumping langsung) cuma untuk satu muatan,
   * jadi kembali ke titik buang fleet dan Dumping langsung ditutup (buang di tujuan = selesai, di tempat lain = batal).
   *
   * Keluar area buang belum tentu berarti muatan itu dibuang. Tidak dihitung kalau sensor muatan masih isi
   * (`sensorLoaded`, null = tidak ada sensor), keluarnya sebelum Dumping langsung diterima (telemetri telat), atau truk
   * sudah menunggu di area lain saat menerima. Yang terakhir tetap dihitung kalau sensornya kosong.
   */
  onDumped(
    unitId: string,
    c: Pick<CycleRecord, 'dumpGeofenceId' | 'dumpArriveAt' | 'dumpEndAt'>,
    sensorLoaded: boolean | null,
  ) {
    const info = this.ctx.units.get(unitId)
    const gf = info?.dumpGeofenceId
    if (!info || !gf || sensorLoaded) return
    const done = c.dumpGeofenceId === gf
    const order = this.activeDumpNow(unitId)
    if (order) {
      const since = done || sensorLoaded === false ? c.dumpEndAt : (c.dumpArriveAt ?? c.dumpEndAt)
      if (since <= order.ackTs) return
    }
    this.endDumpOverride(info, gf, done ? c.dumpEndAt : null)
  }

  /** Lepas titik buang khusus `gf` dan tutup Dumping langsung ke sana: `doneAt` = jam selesai, null = batal. */
  private endDumpOverride(info: UnitInfo, gf: string, doneAt: number | null) {
    const unitId = info.id
    if (this.activeDumpNow(unitId)) this.dumpNow.delete(unitId)
    info.dumpGeofenceId = null
    this.writer.enqueue('dump-override-clear', async (sql) => {
      const closed = await sql.begin(async (t) => {
        const tx = t as unknown as Db
        const rows = await tx<OrderRow[]>`
          UPDATE dispatch_order
          SET status = ${doneAt ? 'completed' : 'cancelled'}, completed_at = ${doneAt ? new Date(doneAt) : null}
          WHERE unit_id = ${unitId} AND kind = 'dump_now' AND status IN ('acknowledged', 'in_progress')
            AND target->>'dumpGeofenceId' = ${gf}
          RETURNING ${tx.unsafe(ORDER_COLS)}`
        // cuma kalau masih titik yang sama (Next to dump lain yang berlaku sesudahnya tidak ikut terhapus)
        await tx`UPDATE fleet_assignment SET dump_geofence_id = NULL
                 WHERE unit_id = ${unitId} AND ended_at IS NULL AND dump_geofence_id = ${gf}`
        return rows
      })
      if (doneAt) for (const o of closed) this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
      this.publish({ type: 'order_updated', data: { kind: 'assignment', unitId } }, unitId)
    })
  }

  /**
   * Muatan unit dari telemetri. Next to dump berlaku di muat selesai berikutnya: kosong jadi bermuatan sesudah
   * diterima. Truk yang bermuatan saat diterima buang dulu di titik buang lama (kosong, lalu muat lagi).
   * Muatan pertama sesudah restart cuma dicatat (belum tahu sebelumnya kosong atau tidak).
   *
   * Muat lagi di front (`front`) berarti muatan Dumping langsung sudah dibuang di tempat lain tanpa terbaca: batal.
   * Sensor saja tidak cukup: ada yang cuma terbaca saat buang, jadi tampak baru bermuatan di tujuan.
   */
  onLoadState(unitId: string, loaded: boolean, ts: number, front = loaded) {
    const prev = this.lastLoaded.get(unitId)
    const since = prev?.loaded === false && loaded ? ts : (prev?.since ?? 0)
    this.lastLoaded.set(unitId, { loaded, front, since })
    const n = this.activeDumpNow(unitId)
    const info = this.ctx.units.get(unitId)
    if (n && info && prev?.front === false && front && since > n.ackTs)
      this.endDumpOverride(info, n.geofenceId, null)
    if (prev?.loaded !== false || !loaded) return
    const d = this.deferred.get(unitId)
    if (d?.kind !== 'next_dump' || ts <= d.ackTs) return
    this.deferred.delete(unitId)
    this.applyNextDump(unitId, d, ts)
  }

  /**
   * Perintah unit dibatalkan dispatcher (`orderId`) atau diganti perintah baru (`orderId` null, `keep` = perintah
   * baru itu): pantauan next_dump/next_load yang belum berlaku dibuang. Dumping langsung yang titik buangnya sudah
   * berlaku tetap dipantau sampai buang di sana, kecuali dibatalkan langsung.
   */
  onOrderGone(unitId: string, orderId: number | null, keep: number | null = null) {
    const d = this.deferred.get(unitId)
    if (d && d.orderId !== keep && (orderId === null || d.orderId === orderId)) this.deferred.delete(unitId)
    const n = this.dumpNow.get(unitId)
    if (n && orderId !== null && n.orderId === orderId) this.dumpNow.delete(unitId)
  }

  /** Ada perintah Assign yang menunggu momennya (dipakai tes dan saran dispatch). */
  pendingFor(unitId: string): { orderId: number; kind: string } | null {
    const d = this.deferred.get(unitId)
    if (d) return { orderId: d.orderId, kind: d.kind }
    const n = this.dumpNow.get(unitId)
    return n ? { orderId: n.orderId, kind: 'dump_now' } : null
  }

  private track(o: OrderRow, ackTs: number) {
    if (o.kind === 'next_dump' || o.kind === 'next_load') {
      // perintah lain sudah diterima sesudah ini: yang lama tidak dipantau
      const last = this.lastAcked.get(o.unitId)
      if (last !== undefined && last !== o.id) return
      this.deferred.set(o.unitId, {
        orderId: o.id,
        kind: o.kind,
        ackTs,
        fleetId: o.fleetId,
        dumpGeofenceId: o.target?.dumpGeofenceId ?? null,
        createdBy: o.createdBy,
      })
    } else if (o.kind === 'dump_now' && o.target?.dumpGeofenceId) {
      this.dumpNow.set(o.unitId, { orderId: o.id, geofenceId: o.target.dumpGeofenceId, ackTs })
    }
  }

  /** Fleet truk berganti di memori: titik buang khusus kembali ke titik buang fleet. */
  private setFleet(unitId: string, fleetId: string | null) {
    const info = this.ctx.units.get(unitId)
    if (info) {
      info.fleetId = fleetId
      info.dumpGeofenceId = null
    }
    this.dumpNow.delete(unitId)
    this.pendingAssign.delete(unitId)
  }

  /**
   * Terapkan dalam satu transaksi, cuma kalau perintah masih `in_progress` (Batalkan yang lebih dulu menang).
   * Kembali baris perintah yang selesai, null kalau sudah dibatalkan/diganti.
   */
  private async applyOnce(sql: Db, orderId: number, ts: number, effect: (tx: Db) => Promise<void>) {
    return sql.begin(async (tx) => {
      const t = tx as unknown as Db
      const [o] = await t<OrderRow[]>`
        UPDATE dispatch_order SET status = 'completed', completed_at = ${new Date(ts)}
        WHERE id = ${orderId} AND status = 'in_progress'
        RETURNING ${t.unsafe(ORDER_COLS)}`
      if (!o) return null
      await effect(t)
      return o
    })
  }

  private applyNextDump(unitId: string, d: Deferred, ts: number) {
    this.writer.enqueue('order-next-dump', async (sql) => {
      const o = await this.applyOnce(sql, d.orderId, ts, async (tx) => {
        await tx`UPDATE fleet_assignment SET dump_geofence_id = ${d.dumpGeofenceId}
                 WHERE unit_id = ${unitId} AND ended_at IS NULL`
        // muatan baru: muatan yang disuruh dump_now sudah dibuang di tempat lain
        await this.closeReplaced(tx, { id: d.orderId, unitId }, ['dump_now'], new Date(ts))
      })
      if (!o) return
      this.dumpNow.delete(unitId)
      const info = this.ctx.units.get(unitId)
      if (info) info.dumpGeofenceId = d.dumpGeofenceId
      this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
    })
  }

  private applyNextLoad(unitId: string, d: Deferred, ts: number) {
    this.writer.enqueue('order-next-load', async (sql) => {
      const at = new Date(ts)
      const o = await this.applyOnce(sql, d.orderId, ts, async (tx) => {
        // sama dengan assign_fleet: assignment lama ditutup, yang baru (titik buang fleet) dibuka
        await tx`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${unitId} AND ended_at IS NULL`
        await tx`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, assigned_by, reason, acknowledged_at)
                 VALUES (${unitId}, ${d.fleetId}, ${at}, ${d.createdBy}, ${`Perintah dispatch #${d.orderId}`}, ${at})`
        await this.closeReplaced(tx, { id: d.orderId, unitId }, FLEET_MOVE_ENDS, at)
      })
      if (!o) return
      this.setFleet(unitId, d.fleetId)
      this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
      this.publish({ type: 'order_updated', data: { kind: 'assignment', unitId } }, unitId)
    })
  }

  /** Unit tiba di fasilitas tujuan perintah (workshop / isi BBM). */
  onFacility(unitId: string, facility: string, ts: number) {
    const kind = facility === 'workshop' ? 'go_to_workshop' : facility === 'fuel_station' ? 'refuel' : null
    if (!kind) return
    this.writer.enqueue('order-facility', async (sql) => {
      const [o] = await sql<{ id: number }[]>`
        SELECT id FROM dispatch_order WHERE unit_id = ${unitId} AND kind = ${kind} AND status = 'in_progress'
        ORDER BY created_at DESC LIMIT 1`
      if (o) this.complete(o.id, unitId, ts)
    })
  }

  private complete(orderId: number, unitId: string, ts: number) {
    this.writer.enqueue('order-complete', async (sql) => {
      const [o] = await sql<OrderRow[]>`
        UPDATE dispatch_order SET status = 'completed', completed_at = ${new Date(ts)}
        WHERE id = ${orderId} AND status IN ('acknowledged', 'in_progress')
        RETURNING ${sql.unsafe(ORDER_COLS)}`
      if (o) this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
    })
  }

  /** Fleet diaktifkan/dinonaktifkan dari web: muat ulang status fleet. */
  async reloadFleets() {
    const rows = await this.sql<FleetInfo[]>`
      SELECT id, name, loader_unit_id, material_code, is_active, load_geofence_id, dump_geofence_id, calibration
      FROM fleet ORDER BY id`
    // sinkron penuh: fleet yang dihapus ikut keluar dari memori (Map yang sama)
    const ids = new Set(rows.map((f) => f.id))
    for (const id of [...this.ctx.fleets.keys()]) if (!ids.has(id)) this.ctx.fleets.delete(id)
    for (const f of rows) this.ctx.fleets.set(f.id, f)
  }

  // ------------------------------------------------------------- saran

  /**
   * Evaluasi saran dispatch (tiap 60 detik waktu site). Angka perencanaan memakai kalibrasi fleet
   * (waktu muat & CT tanpa antri) dengan jumlah truk aktual. Saran sama tidak dibuat berulang.
   */
  /**
   * Fleet untuk saran: jumlah truk aktual tanpa truk yang menunggu pindah dan tanpa truk breakdown/maintenance
   * (tidak dihitung dan tidak disarankan pindah). Fleet yang excavatornya breakdown/maintenance tidak ikut.
   */
  snapshots(): FleetSnapshot[] {
    const trucksBy = new Map<string, string[]>()
    for (const u of this.ctx.units.values()) {
      if (!isHauler(u.cls) || !u.fleetId) continue
      // truk yang masih punya perintah pindah belum dihitung
      if (this.pendingAssign.has(u.id) && this.pendingAssign.get(u.id)?.fleetId !== u.fleetId) continue
      trucksBy.set(u.fleetId, [...(trucksBy.get(u.fleetId) ?? []), u.id])
    }
    const snapshots: FleetSnapshot[] = []
    for (const f of this.ctx.fleets.values()) {
      const { working } = splitWorkingTrucks((trucksBy.get(f.id) ?? []).sort(), this.statusOf)
      const truckModel = f.calibration.truck_model
      // fleet dikunci front (tanpa excavator): semua model truk boleh pindah ke sini asal materialnya sama
      const loader = f.loaderUnitId ? this.ctx.units.get(f.loaderUnitId) : undefined
      const passes = (loader?.specs as { passes?: Record<string, number> } | undefined)?.passes
      snapshots.push({
        id: f.id,
        trucks: working.length,
        loadMin: f.calibration.load_min,
        cycleMinNoQueue: f.calibration.cycle_time_min_no_queue,
        payload: payloadFor(this.ctx, truckModel, f.materialCode),
        truckModel,
        acceptsTruckModels: loader ? Object.keys(passes ?? {}) : null,
        material: f.materialCode,
        active: f.isActive && !(f.loaderUnitId && isOutOfService(this.statusOf(f.loaderUnitId))),
        // truk terakhir dalam urutan kode dipindah duluan (konvensi papan dispatch)
        movableTruckIds: [...working].reverse(),
      })
    }
    return snapshots
  }

  evaluate(now: number) {
    if (now - this.lastEval < 60_000) return
    this.lastEval = now
    const s = suggestRebalance(this.snapshots())
    this.writer.enqueue('suggestion', async (sql) => {
      const open = await sql<{ id: number; fromFleetId: string; toFleetId: string; unitIds: string[] }[]>`
        SELECT id, from_fleet_id, to_fleet_id, unit_ids FROM dispatch_suggestion WHERE status = 'open'`
      const units = s ? [...s.unitIds].sort() : []
      const same = open.find(
        (o) =>
          s &&
          o.fromFleetId === s.fromFleetId &&
          o.toFleetId === s.toFleetId &&
          [...o.unitIds].sort().join() === units.join(),
      )
      // saran lama yang sudah tidak relevan: kedaluwarsa
      for (const o of open) {
        if (o.id === same?.id) continue
        // cuma yang masih open: dispatcher bisa menyetujui di antara SELECT dan UPDATE ini
        const [x] = await sql`UPDATE dispatch_suggestion SET status = 'expired', decided_at = ${new Date(now)}
                              WHERE id = ${o.id} AND status = 'open' RETURNING id`
        if (!x) continue
        await sql`UPDATE alert SET status = 'dismissed', resolved_at = ${new Date(now)}
                  WHERE ref_table = 'dispatch_suggestion' AND ref_id = ${o.id} AND status IN ('open', 'acknowledged')`
        this.publish({ type: 'suggestion', data: { id: o.id, status: 'expired' } })
      }
      if (!s || same) return
      const from = this.ctx.fleets.get(s.fromFleetId)
      const to = this.ctx.fleets.get(s.toFleetId)
      const fromName = from?.name ?? s.fromFleetId
      const toName = to?.name ?? s.toFleetId
      const toMaterial = to ? this.ctx.materials.get(to.materialCode) : undefined
      const unit = toMaterial ? unitLabel(toMaterial.unit) : 'BCM'
      const reason =
        `Pindahkan ${units.join(' & ')} dari ${fromName} ke ${toName}. ` +
        `Antri ${fromName} ${fmtNumber(s.before.from.queueMin, 1)} jadi ${fmtNumber(s.after.from.queueMin, 1)} mnt/rit, ` +
        `produksi naik ~${fmtNumber(s.gainPerHour)} ${unit}/jam.`
      const expected = {
        before: { [s.fromFleetId]: s.before.from, [s.toFleetId]: s.before.to },
        after: { [s.fromFleetId]: s.after.from, [s.toFleetId]: s.after.to },
        gain_per_hour: s.gainPerHour,
        gain_per_shift: s.gainPerHour * 9.5,
        unit,
      }
      const [row] = await sql<{ id: number }[]>`
        INSERT INTO dispatch_suggestion (created_at, kind, from_fleet_id, to_fleet_id, unit_ids, reason, expected)
        VALUES (${new Date(now)}, 'rebalance', ${s.fromFleetId}, ${s.toFleetId}, ${units}::text[], ${reason},
                ${sql.json(expected as never)})
        RETURNING id`
      if (!row) return
      const a = await insertAlert(sql, {
        type: 'dispatch_suggestion',
        severity: 'info',
        unitId: null,
        refTable: 'dispatch_suggestion',
        refId: row.id,
        title: `Saran dispatch: ${units.join(' & ')} ke ${toName}`,
        message: reason,
        targetRoles: ['dispatcher'],
        createdAt: new Date(now),
      })
      this.publish({ type: 'alert', data: a })
      this.publish({
        type: 'suggestion',
        data: {
          id: row.id,
          status: 'open',
          reason,
          unitIds: units,
          fromFleetId: s.fromFleetId,
          toFleetId: s.toFleetId,
          expected,
        },
      })
    })
  }

  /** Reset demo: muat ulang assignment truk dari DB, lupakan perintah yang menunggu. */
  async resetFromDb() {
    this.pendingAssign.clear()
    this.pendingArrival.clear()
    this.lastAcked.clear()
    this.deferred.clear()
    this.dumpNow.clear()
    this.lastLoaded.clear()
    await this.reloadFleets()
    const rows = await this.sql<{ unitId: string; fleetId: string | null; dumpGeofenceId: string | null }[]>`
      SELECT unit_id, fleet_id, dump_geofence_id FROM fleet_assignment WHERE ended_at IS NULL`
    for (const r of rows) {
      const u = this.ctx.units.get(r.unitId)
      if (u) {
        u.fleetId = r.fleetId
        u.dumpGeofenceId = r.dumpGeofenceId
      }
    }
  }

  /** Paksa evaluasi berikutnya segera (skenario SCN-05). */
  forceEvaluate() {
    this.lastEval = 0
  }
}
