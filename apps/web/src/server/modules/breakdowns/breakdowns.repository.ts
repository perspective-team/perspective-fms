import 'server-only'
import { db } from '../../db'

export type BreakdownDto = {
  id: number
  unitId: string
  unitModel: string
  operatorId: string | null
  operatorName: string | null
  categoryCode: string
  categoryName: string
  categoryIcon: string | null
  mttrMin: [number, number] | null
  description: string | null
  source: string
  status: 'reported' | 'acknowledged' | 'mechanic_dispatched' | 'in_repair' | 'resolved'
  locationLabel: string | null
  lon: number | null
  lat: number | null
  reportedAt: string
  acknowledgedAt: string | null
  mechanicDispatchedAt: string | null
  mechanicArrivedAt: string | null
  resolvedAt: string | null
  assignedTo: string | null
  unitClass: string
  /** truk/excavator pengganti (Cari pengganti) untuk breakdown ini */
  replacementUnitId: string | null
  /** fleet truk ini sebelum dikeluarkan karena breakdown, atau fleet excavator yang masih diganti (saran Kembalikan) */
  returnFleetId: string | null
  /** estimasi unit ready dari dispatcher (menggantikan perkiraan MTTR kategori), dan nama yang terakhir mengubah */
  readyEtaAt: string | null
  readyEtaByName: string | null
  /** HM saat dilaporkan & saat selesai (telemetri), detik mesin hidup selama breakdown (dihitung worker saat selesai) */
  hmAtReport: number | null
  hmAtResolve: number | null
  engineSeconds: number | null
  /** 'manual' kalau HM pernah diisi/dikoreksi orang di kartu Breakdown */
  hmSource: 'auto' | 'manual'
}

type Row = Omit<
  BreakdownDto,
  | 'reportedAt'
  | 'acknowledgedAt'
  | 'mechanicDispatchedAt'
  | 'mechanicArrivedAt'
  | 'resolvedAt'
  | 'mttrMin'
  | 'readyEtaAt'
> & {
  reportedAt: Date
  acknowledgedAt: Date | null
  mechanicDispatchedAt: Date | null
  mechanicArrivedAt: Date | null
  resolvedAt: Date | null
  readyEtaAt: Date | null
  mttrLo: number | null
  mttrHi: number | null
}

const iso = (d: Date | null) => d?.toISOString() ?? null

function toDto(r: Row): BreakdownDto {
  const { mttrLo, mttrHi, ...rest } = r
  return {
    ...rest,
    mttrMin: mttrLo != null && mttrHi != null ? [mttrLo, mttrHi] : null,
    reportedAt: r.reportedAt.toISOString(),
    acknowledgedAt: iso(r.acknowledgedAt),
    mechanicDispatchedAt: iso(r.mechanicDispatchedAt),
    mechanicArrivedAt: iso(r.mechanicArrivedAt),
    resolvedAt: iso(r.resolvedAt),
    readyEtaAt: iso(r.readyEtaAt),
  }
}

const SELECT = `
  SELECT b.id, b.unit_id, u.model_id AS unit_model, b.operator_id, o.full_name AS operator_name,
         b.category_code, c.name AS category_name, c.icon AS category_icon,
         lower(c.mttr_min) AS mttr_lo, upper(c.mttr_min) - 1 AS mttr_hi,
         b.description, b.source, b.status, b.location_label, ST_X(b.geom) AS lon, ST_Y(b.geom) AS lat,
         b.reported_at, b.acknowledged_at, b.mechanic_dispatched_at, b.mechanic_arrived_at, b.resolved_at, b.assigned_to,
         u.class AS unit_class,
         b.hm_at_report::float8 AS hm_at_report, b.hm_at_resolve::float8 AS hm_at_resolve, b.engine_seconds, b.hm_source,
         b.ready_eta_at, (SELECT au.full_name FROM app_user au WHERE au.id = b.ready_eta_by) AS ready_eta_by_name,
         coalesce(
           (SELECT o.unit_id FROM dispatch_order o
            WHERE o.kind = 'assign_fleet' AND o.status <> 'cancelled' AND (o.target->>'breakdownId')::bigint = b.id
            ORDER BY o.created_at DESC, o.id DESC LIMIT 1),
           (SELECT lr.replacement_unit_id FROM loader_replacement lr WHERE lr.breakdown_id = b.id
            ORDER BY lr.id DESC LIMIT 1)) AS replacement_unit_id,
         coalesce(
           (SELECT prev.fleet_id FROM fleet_assignment fa
            JOIN LATERAL (SELECT p.fleet_id FROM fleet_assignment p
                          WHERE p.unit_id = fa.unit_id AND p.id < fa.id ORDER BY p.id DESC LIMIT 1) prev ON true
            WHERE fa.breakdown_id = b.id AND fa.ended_at IS NULL AND fa.fleet_id IS NULL
            ORDER BY fa.id DESC LIMIT 1),
           (SELECT lr.fleet_id FROM loader_replacement lr
            WHERE lr.breakdown_id = b.id AND lr.returned_at IS NULL)) AS return_fleet_id
  FROM breakdown b
  JOIN unit u ON u.id = b.unit_id
  JOIN breakdown_category c ON c.code = b.category_code
  LEFT JOIN operator o ON o.id = b.operator_id`

/** Breakdown aktif + yang selesai sejak `since`. */
export async function listBoard(since: Date): Promise<BreakdownDto[]> {
  const sql = db()
  const rows = await sql<Row[]>`
    ${sql.unsafe(SELECT)}
    WHERE b.status <> 'resolved' OR b.resolved_at >= ${since}
    ORDER BY b.reported_at DESC LIMIT 200`
  return rows.map(toDto)
}

export async function getBreakdown(id: number): Promise<BreakdownDto | null> {
  const sql = db()
  const [r] = await sql<Row[]>`${sql.unsafe(SELECT)} WHERE b.id = ${id}`
  return r ? toDto(r) : null
}

export async function openBreakdownForUnit(unitId: string): Promise<number | null> {
  const [r] = await db()<{ id: number }[]>`
    SELECT id FROM breakdown WHERE unit_id = ${unitId} AND status <> 'resolved' ORDER BY reported_at DESC LIMIT 1`
  return r?.id ?? null
}

/** Tambah keterangan ke breakdown (baris baru di bawah keterangan lama). */
export async function appendDescription(id: number, text: string) {
  await db()`
    UPDATE breakdown SET description = CASE
      WHEN coalesce(description, '') = '' THEN ${text}
      ELSE description || E'\n' || ${text} END
    WHERE id = ${id}`
}

export async function categoryExists(code: string): Promise<boolean> {
  const [r] = await db()<{ code: string }[]>`SELECT code FROM breakdown_category WHERE code = ${code}`
  return !!r
}

export async function setStatus(
  id: number,
  status: BreakdownDto['status'],
  at: Date,
  fields: { assignedTo?: string; acknowledgedBy?: string },
  /** status + mekanik yang dibaca pemanggil: berubah sejak itu (orang lain, layar basi) = false, tidak ditulis */
  expect: { status: BreakdownDto['status']; assignedTo: string | null },
): Promise<boolean> {
  const sql = db()
  const rows = await sql`
    UPDATE breakdown SET
      status = ${status},
      acknowledged_at = coalesce(acknowledged_at, ${at}),
      acknowledged_by = coalesce(acknowledged_by, ${fields.acknowledgedBy ?? null}),
      mechanic_dispatched_at = CASE WHEN ${status} IN ('mechanic_dispatched', 'in_repair', 'resolved')
                               THEN coalesce(mechanic_dispatched_at, ${at}) ELSE mechanic_dispatched_at END,
      mechanic_arrived_at = CASE WHEN ${status} IN ('in_repair', 'resolved')
                            THEN coalesce(mechanic_arrived_at, ${at}) ELSE mechanic_arrived_at END,
      resolved_at = CASE WHEN ${status} = 'resolved' THEN ${at} ELSE resolved_at END,
      assigned_to = coalesce(${fields.assignedTo ?? null}, assigned_to)
    WHERE id = ${id} AND status = ${expect.status} AND assigned_to IS NOT DISTINCT FROM ${expect.assignedTo}
    RETURNING id`
  return rows.length > 0
}

/** Simpan estimasi unit ready + catat di audit_log (nilai lama dan baru) dalam satu transaksi. */
export async function setReadyEta(id: number, eta: Date, actor: string, at: Date): Promise<void> {
  await db().begin(async (tx) => {
    const [old] = await tx<{ readyEtaAt: Date | null }[]>`
      SELECT ready_eta_at FROM breakdown WHERE id = ${id} FOR UPDATE`
    await tx`
      UPDATE breakdown SET ready_eta_at = ${eta}, ready_eta_by = (SELECT id FROM app_user WHERE id = ${actor}),
             ready_eta_set_at = ${at}
      WHERE id = ${id}`
    const data = { from: old?.readyEtaAt?.toISOString() ?? null, to: eta.toISOString() }
    await tx`INSERT INTO audit_log (ts, actor, action, entity, entity_id, data)
             VALUES (${at}, ${actor}, 'breakdown.eta', 'breakdown', ${String(id)}, ${tx.json(data)})`
  })
}

/** HM manual: simpan nilai baru, tandai sumber manual, catat nilai lama + baru di audit_log (satu transaksi). */
export async function setHmManual(
  id: number,
  hm: { report: number | null; resolve: number | null | undefined },
  actor: string,
  at: Date,
): Promise<void> {
  await db().begin(async (tx) => {
    const [old] = await tx<{ hmAtReport: number | null; hmAtResolve: number | null }[]>`
      SELECT hm_at_report::float8 AS hm_at_report, hm_at_resolve::float8 AS hm_at_resolve
      FROM breakdown WHERE id = ${id} FOR UPDATE`
    const resolve = hm.resolve === undefined ? (old?.hmAtResolve ?? null) : hm.resolve
    await tx`
      UPDATE breakdown SET hm_at_report = ${hm.report}, hm_at_resolve = ${resolve}, hm_source = 'manual'
      WHERE id = ${id}`
    const data = { from: old ?? null, to: { hmAtReport: hm.report, hmAtResolve: resolve } }
    await tx`INSERT INTO audit_log (ts, actor, action, entity, entity_id, data)
             VALUES (${at}, ${actor}, 'breakdown.hm', 'breakdown', ${String(id)}, ${tx.json(data)})`
  })
}

export async function setCategoryCode(id: number, code: string): Promise<void> {
  await db()`UPDATE breakdown SET category_code = ${code} WHERE id = ${id}`
}

export async function categories() {
  return db()<{ code: string; name: string; icon: string | null }[]>`
    SELECT code, name, icon FROM breakdown_category ORDER BY code`
}

export async function alertIdForBreakdown(id: number): Promise<number | null> {
  const [r] = await db()<{ id: number }[]>`
    SELECT id FROM alert WHERE ref_table = 'breakdown' AND ref_id = ${id} ORDER BY created_at DESC LIMIT 1`
  return r?.id ?? null
}
