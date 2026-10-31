/**
 * Dispatch di worker: efek perintah yang diterima operator (assignment fleet), penyelesaian perintah,
 * dan saran dispatch otomatis berbasis match factor (docs/03-domain-mining.md bagian 5).
 */
import type { Db } from '@fms/db'
import { insertAlert } from '@fms/db'
import { type FleetSnapshot, fmtNumber, suggestRebalance } from '@fms/domain'
import type { UiEvent } from '@fms/shared'
import type { Ctx, FleetInfo } from './context'
import type { DbWriter } from './writer'

type Publish = (ev: UiEvent, unitId?: string) => void

export type OrderRow = {
  id: number
  unitId: string
  kind: string
  fleetId: string | null
  status: string
  createdBy: string | null
  createdAt: Date
  acknowledgedAt: Date | null
  completedAt: Date | null
  suggestionId: number | null
}

const ORDER_COLS = `id, unit_id, kind, fleet_id, status, created_by, created_at, acknowledged_at, completed_at, suggestion_id`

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
  private lastEval = 0
  private payloadByModel = new Map<string, number>()

  constructor(
    private readonly ctx: Ctx,
    private readonly sql: Db,
    private readonly writer: DbWriter,
    private readonly publish: Publish,
  ) {}

  async init() {
    const rows = await this.sql<OrderRow[]>`
      SELECT ${this.sql.unsafe(ORDER_COLS)} FROM dispatch_order
      WHERE kind = 'assign_fleet' AND status IN ('acknowledged', 'in_progress')`
    for (const o of rows) this.pendingAssign.set(o.unitId, { orderId: o.id, fleetId: o.fleetId })
  }

  /** Operator menekan "Terima" (tablet asli atau operator tiruan). */
  onOrderAcked(orderId: number, unitId: string, ts: number) {
    this.writer.enqueue('order-ack', async (sql) => {
      const at = new Date(ts)
      const [o] = await sql<OrderRow[]>`
        UPDATE dispatch_order
        SET acknowledged_at = coalesce(acknowledged_at, ${at}),
            status = CASE WHEN kind IN ('standby', 'resume', 'follow_route') THEN 'completed' ELSE 'in_progress' END,
            completed_at = CASE WHEN kind IN ('standby', 'resume', 'follow_route') THEN ${at} ELSE completed_at END
        WHERE id = ${orderId} AND unit_id = ${unitId} AND status = 'sent'
        RETURNING ${sql.unsafe(ORDER_COLS)}`
      if (!o) return
      if (o.kind === 'assign_fleet') {
        await sql`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${unitId} AND ended_at IS NULL`
        await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, assigned_by, reason)
                  VALUES (${unitId}, ${o.fleetId}, ${at}, ${o.createdBy}, ${`Perintah dispatch #${o.id}`})`
        const info = this.ctx.units.get(unitId)
        if (info) info.fleetId = o.fleetId
        this.pendingAssign.set(unitId, { orderId: o.id, fleetId: o.fleetId })
      }
      this.publish({ type: 'order_updated', data: orderEvent(o) }, unitId)
    })
  }

  /** Ritase valid tercatat: perintah pindah fleet selesai kalau ritasenya di fleet baru. */
  onCycle(unitId: string, fleetId: string | null, ts: number) {
    const p = this.pendingAssign.get(unitId)
    if (!p || p.fleetId !== fleetId) return
    this.pendingAssign.delete(unitId)
    this.complete(p.orderId, unitId, ts)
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
    for (const f of rows) this.ctx.fleets.set(f.id, f)
  }

  // ------------------------------------------------------------- saran

  private payloadFor(modelId: string, material: string): number {
    const key = `${modelId}|${material}`
    let p = this.payloadByModel.get(key)
    if (p === undefined) {
      const unit = [...this.ctx.units.values()].find((u) => u.modelId === modelId)
      p = unit?.specs.payload?.[material] ?? Object.values(unit?.specs.payload ?? {})[0] ?? 0
      this.payloadByModel.set(key, p)
    }
    return p
  }

  /**
   * Evaluasi saran dispatch (tiap 60 detik waktu site). Angka perencanaan memakai kalibrasi fleet
   * (waktu muat & CT tanpa antri) dengan jumlah truk aktual. Saran sama tidak dibuat berulang.
   */
  evaluate(now: number) {
    if (now - this.lastEval < 60_000) return
    this.lastEval = now
    const trucksBy = new Map<string, string[]>()
    for (const u of this.ctx.units.values()) {
      if (u.cls !== 'dump_truck' || !u.fleetId) continue
      // truk yang masih punya perintah pindah belum dihitung
      if (this.pendingAssign.has(u.id) && this.pendingAssign.get(u.id)?.fleetId !== u.fleetId) continue
      trucksBy.set(u.fleetId, [...(trucksBy.get(u.fleetId) ?? []), u.id])
    }
    const snapshots: FleetSnapshot[] = []
    for (const f of this.ctx.fleets.values()) {
      const trucks = (trucksBy.get(f.id) ?? []).sort()
      const truckModel = f.calibration.truck_model
      const loader = this.ctx.units.get(f.loaderUnitId)
      const passes = (loader?.specs as { passes?: Record<string, number> } | undefined)?.passes ?? {}
      snapshots.push({
        id: f.id,
        trucks: trucks.length,
        loadMin: f.calibration.load_min,
        cycleMinNoQueue: f.calibration.cycle_time_min_no_queue,
        payload: this.payloadFor(truckModel, f.materialCode),
        truckModel,
        acceptsTruckModels: Object.keys(passes),
        material: f.materialCode,
        active: f.isActive,
        // truk terakhir dalam urutan kode dipindah duluan (konvensi papan dispatch)
        movableTruckIds: [...trucks].sort().reverse(),
      })
    }
    const s = suggestRebalance(snapshots)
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
        await sql`UPDATE dispatch_suggestion SET status = 'expired', decided_at = ${new Date(now)} WHERE id = ${o.id}`
        await sql`UPDATE alert SET status = 'dismissed', resolved_at = ${new Date(now)}
                  WHERE ref_table = 'dispatch_suggestion' AND ref_id = ${o.id} AND status IN ('open', 'acknowledged')`
        this.publish({ type: 'suggestion', data: { id: o.id, status: 'expired' } })
      }
      if (!s || same) return
      const from = this.ctx.fleets.get(s.fromFleetId)
      const to = this.ctx.fleets.get(s.toFleetId)
      const fromName = from?.loaderUnitId ?? s.fromFleetId
      const toName = to?.loaderUnitId ?? s.toFleetId
      const unit = to?.materialCode === 'COAL' ? 'ton' : 'BCM'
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
    await this.reloadFleets()
    const rows = await this.sql<{ unitId: string; fleetId: string | null }[]>`
      SELECT unit_id, fleet_id FROM fleet_assignment WHERE ended_at IS NULL`
    for (const r of rows) {
      const u = this.ctx.units.get(r.unitId)
      if (u) u.fleetId = r.fleetId
    }
  }

  /** Paksa evaluasi berikutnya segera (skenario SCN-05). */
  forceEvaluate() {
    this.lastEval = 0
  }
}
