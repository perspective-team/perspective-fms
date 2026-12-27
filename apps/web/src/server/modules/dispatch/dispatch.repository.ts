import 'server-only'
import type { Db } from '@fms/db'
import type { FleetMove } from '@fms/domain'
import { HAULER_CLASSES } from '@fms/shared'
import type { OrderLite } from '@/lib/orders'
import { db, type Tx } from '../../db'

export type FleetBoardRow = {
  id: string
  name: string
  materialCode: string
  materialName: string
  materialUnit: string
  isActive: boolean
  loadGeofenceId: string
  loadName: string
  dumpName: string | null
  haulKm: number | null
  calibration: Record<string, number | string | null>
  /** pusat area front (lokasi pit) */
  loadLon: number | null
  loadLat: number | null
}

export async function fleets(): Promise<FleetBoardRow[]> {
  return db()<FleetBoardRow[]>`
    SELECT f.id, f.name, f.material_code, m.name AS material_name,
           m.unit AS material_unit, f.is_active, f.load_geofence_id, lg.name AS load_name, dg.name AS dump_name,
           round((r.length_m / 1000)::numeric, 2) AS haul_km, f.calibration,
           ST_X(ST_Centroid(lg.geom))::float8 AS load_lon, ST_Y(ST_Centroid(lg.geom))::float8 AS load_lat
    FROM fleet f
    JOIN material m ON m.code = f.material_code
    JOIN geofence lg ON lg.id = f.load_geofence_id
    LEFT JOIN geofence dg ON dg.id = f.dump_geofence_id
    LEFT JOIN route r ON r.id = f.haul_route_id
    ORDER BY f.id`
}

export type TruckRow = {
  id: string
  modelId: string
  fleetId: string | null
  crewAName: string | null
  crewBName: string | null
}

export async function trucks(): Promise<TruckRow[]> {
  return db()<TruckRow[]>`
    SELECT u.id, u.model_id, fa.fleet_id,
           (SELECT o.full_name FROM unit_roster r JOIN operator o ON o.id = r.operator_id WHERE r.unit_id = u.id AND r.crew = 'A') AS crew_a_name,
           (SELECT o.full_name FROM unit_roster r JOIN operator o ON o.id = r.operator_id WHERE r.unit_id = u.id AND r.crew = 'B') AS crew_b_name
    FROM unit u LEFT JOIN fleet_assignment fa ON fa.unit_id = u.id AND fa.ended_at IS NULL
    WHERE u.class = ANY(${HAULER_CLASSES}::text[]) AND u.is_active ORDER BY u.id`
}

type OrderRow = Omit<OrderLite, 'createdAt' | 'acknowledgedAt' | 'completedAt'> & {
  createdAt: Date
  acknowledgedAt: Date | null
  completedAt: Date | null
  createdBy: string | null
  suggestionId: number | null
}

const iso = (d: Date | null) => d?.toISOString() ?? null
const toOrder = (r: OrderRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  acknowledgedAt: iso(r.acknowledgedAt),
  completedAt: iso(r.completedAt),
})
const ORDER_COLS = `id, unit_id, kind, fleet_id, status, note, target, created_by, created_at, acknowledged_at, completed_at, suggestion_id`

/** Perintah terbuka terbaru tiap truk (kartu truk membacanya), ditambah maksimal 60 yang sudah selesai sejak `since`. */
export async function recentOrders(since: Date) {
  const sql = db()
  const cols = sql.unsafe(ORDER_COLS)
  const rows = await sql<OrderRow[]>`
    (SELECT DISTINCT ON (unit_id) ${cols} FROM dispatch_order
     WHERE status IN ('sent', 'acknowledged', 'in_progress')
     ORDER BY unit_id, created_at DESC, id DESC)
    UNION ALL
    (SELECT ${cols} FROM dispatch_order
     WHERE created_at >= ${since} AND status NOT IN ('sent', 'acknowledged', 'in_progress')
     ORDER BY created_at DESC LIMIT 60)
    ORDER BY created_at DESC, id DESC`
  return rows.map(toOrder)
}

/**
 * Perintah pindah fleet yang belum berlaku. `assign_fleet` dan `load_now` berlaku begitu diterima, `next_load` baru
 * sesudah buang berikutnya. Paling banyak satu per truk: `insertOrder` membatalkan yang lama.
 */
export async function openMoves(sql: Db | Tx = db()): Promise<FleetMove[]> {
  return sql<FleetMove[]>`
    SELECT unit_id, fleet_id FROM dispatch_order
    WHERE status IN ('sent', 'in_progress') AND kind IN ('assign_fleet', 'load_now', 'next_load')
      AND (status = 'sent' OR kind = 'next_load')
    ORDER BY id`
}

/** Penambahan truk ke satu fleet antre di sini sampai transaksi selesai. Diambil sebelum kunci unit (`insertOrder`). */
export async function lockFleetLimit(tx: Tx, fleetId: string) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${`fleet-limit:${fleetId}`}))`
}

export async function openOrdersForUnit(unitId: string) {
  const sql = db()
  const rows = await sql<OrderRow[]>`
    SELECT ${sql.unsafe(ORDER_COLS)} FROM dispatch_order WHERE unit_id = ${unitId} AND status = 'sent' ORDER BY created_at`
  return rows.map(toOrder)
}

export async function getOrder(id: number) {
  const sql = db()
  const [r] = await sql<OrderRow[]>`SELECT ${sql.unsafe(ORDER_COLS)} FROM dispatch_order WHERE id = ${id}`
  return r ? toOrder(r) : null
}

/** Kunci advisory per unit untuk membuat perintah (cek + batalkan + simpan dalam satu antrean). */
export const orderLockKey = (unitId: string) => `order:${unitId}`

/** Perintah unit yang belum dijalankan: belum diterima, atau Next to dump/load yang masih menunggu. */
const waiting = (sql: Db | Tx, unitId: string) =>
  sql`unit_id = ${unitId} AND (status = 'sent' OR (status = 'in_progress' AND kind IN ('next_dump', 'next_load')))`

// satu perintah 'sent' per unit: dua dispatcher bersamaan (juga di 2+ instance web) antre di kunci unit ini.
// Kunci yang sama dipakai Cari pengganti (`lockPendingAssign`), dan bisa diambil ulang di transaksi yang sama.
const lockOrders = (sql: Db | Tx, unitId: string) =>
  sql`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${orderLockKey(unitId)}))) AS l`

/** Ada perintah yang akan dibatalkan `insertOrder`? Unit terkunci sampai transaksi selesai. */
export async function hasWaitingOrder(unitId: string, tx: Tx): Promise<boolean> {
  await lockOrders(tx, unitId)
  return (await tx`SELECT 1 FROM dispatch_order WHERE ${waiting(tx, unitId)} LIMIT 1`).length > 0
}

/** Titik buang khusus sedang berlaku (Dumping langsung / Next to dump sampai muatannya dibuang)? */
export async function hasDumpOverride(unitId: string, tx: Tx): Promise<boolean> {
  const rows = await tx`
    SELECT 1 FROM fleet_assignment
    WHERE unit_id = ${unitId} AND ended_at IS NULL AND dump_geofence_id IS NOT NULL`
  return rows.length > 0
}

export async function insertOrder(
  o: {
    unitId: string
    kind: string
    fleetId: string | null
    routeId?: string | null
    target: Record<string, unknown>
    note: string | null
    createdBy: string
    at: Date
    suggestionId: number | null
  },
  sql?: Db | Tx,
): Promise<{ order: ReturnType<typeof toOrder>; replaced: number[] }> {
  if (!sql) return db().begin((tx) => insertOrder(o, tx))
  await lockOrders(sql, o.unitId)
  // perintah lama untuk unit yang sama & belum diterima dibatalkan (perintah terakhir yang berlaku), juga
  // Next to dump/load yang sudah diterima tapi belum berlaku; id-nya dikembalikan supaya pembatalan diumumkan
  const replaced = await sql<{ id: number }[]>`
    UPDATE dispatch_order SET status = 'cancelled' WHERE ${waiting(sql, o.unitId)} RETURNING id`
  const [r] = await sql<OrderRow[]>`
    INSERT INTO dispatch_order (unit_id, kind, fleet_id, route_id, target, note, status, created_by, created_at, suggestion_id)
    VALUES (${o.unitId}, ${o.kind}, ${o.fleetId}, ${o.routeId ?? null}, ${sql.json(o.target as never)}, ${o.note}, 'sent', ${o.createdBy}, ${o.at}, ${o.suggestionId})
    RETURNING ${sql.unsafe(ORDER_COLS)}`
  if (!r) throw new Error('Perintah gagal disimpan')
  return { order: toOrder(r), replaced: replaced.map((x) => x.id) }
}

export type InsertedOrder = Awaited<ReturnType<typeof insertOrder>>

/** Batalkan Next to dump/load yang belum berlaku. null = sudah berlaku, sudah dibatalkan, atau bukan jenis itu. */
export async function cancelDeferredOrder(id: number, sql: Db | Tx) {
  const [r] = await sql<OrderRow[]>`
    UPDATE dispatch_order SET status = 'cancelled'
    WHERE id = ${id} AND kind IN ('next_dump', 'next_load') AND status IN ('sent', 'in_progress')
    RETURNING ${sql.unsafe(ORDER_COLS)}`
  return r ? toOrder(r) : null
}

export async function auditOrder(
  sql: Db | Tx,
  p: {
    actor: string
    action: 'unit_assign' | 'unit_assign_cancel'
    orderId: number
    data: Record<string, unknown>
  },
) {
  await sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
            VALUES (${p.actor}, ${p.action}, 'dispatch_order', ${String(p.orderId)}, ${sql.json(p.data as never)})`
}

/** Area dumping (aktif atau tidak) untuk Assign. */
export async function dumpingArea(id: string) {
  const [r] = await db()<{ id: string; name: string; nodeId: string | null; isActive: boolean }[]>`
    SELECT id, name, node_id, is_active FROM geofence WHERE id = ${id} AND type = 'dumping'`
  return r ?? null
}

/** Fleet truk sekarang + area dumping yang berlaku (titik buang khusus, atau titik buang fleet). */
export async function truckPlacement(unitId: string) {
  const [r] = await db()<{ fleetId: string | null; dumpGeofenceId: string | null }[]>`
    SELECT fa.fleet_id, coalesce(fa.dump_geofence_id, f.dump_geofence_id) AS dump_geofence_id
    FROM fleet_assignment fa LEFT JOIN fleet f ON f.id = fa.fleet_id
    WHERE fa.unit_id = ${unitId} AND fa.ended_at IS NULL`
  return r ?? { fleetId: null, dumpGeofenceId: null }
}

/** Pilihan dialog Assign: area dumping aktif yang tersambung jalan. */
export async function dumpingAreas() {
  return db()<{ id: string; name: string }[]>`
    SELECT id, name FROM geofence WHERE type = 'dumping' AND is_active AND node_id IS NOT NULL ORDER BY name`
}

export type SuggestionRow = {
  id: number
  createdAt: string
  fromFleetId: string
  toFleetId: string
  unitIds: string[]
  reason: string
  expected: Record<string, unknown>
  status: string
}

export async function suggestions(status: string[]) {
  const rows = await db()<(Omit<SuggestionRow, 'createdAt'> & { createdAt: Date })[]>`
    SELECT id, created_at, from_fleet_id, to_fleet_id, unit_ids, reason, expected, status
    FROM dispatch_suggestion WHERE status = ANY(${status}::text[]) ORDER BY created_at DESC LIMIT 20`
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
}

/** Saran yang masih terbuka (belum disetujui/diabaikan/kedaluwarsa). */
export async function openSuggestion(id: number) {
  const [r] = await db()<{ id: number; unitIds: string[]; toFleetId: string }[]>`
    SELECT id, unit_ids, to_fleet_id FROM dispatch_suggestion WHERE id = ${id} AND status = 'open'`
  return r ?? null
}

export async function decideSuggestion(
  id: number,
  status: 'approved' | 'rejected',
  userId: string,
  at: Date,
  sql: Db | Tx = db(),
) {
  const [r] = await sql<{ id: number; unitIds: string[]; toFleetId: string }[]>`
    UPDATE dispatch_suggestion SET status = ${status}, decided_by = ${userId}, decided_at = ${at}
    WHERE id = ${id} AND status = 'open' RETURNING id, unit_ids, to_fleet_id`
  if (r) {
    await sql`UPDATE alert SET status = 'resolved', resolved_at = ${at}, resolved_by = ${userId}
              WHERE ref_table = 'dispatch_suggestion' AND ref_id = ${id} AND status IN ('open', 'acknowledged')`
  }
  return r ?? null
}

/** Aktif/nonaktifkan fleet. `at` jam site (bukan `now()`), `by` pengguna control room (kartu alat muat "Dari"). */
export async function setFleetActive(id: string, active: boolean, p: { by: string; at: Date }) {
  await db()`UPDATE fleet SET is_active = ${active}, updated_at = ${p.at}, updated_by = ${p.by} WHERE id = ${id}`
}

/** Fleet aktif lain yang memakai front loading yang sama dengan fleet ini. */
export async function activeFleetConflict(id: string): Promise<{ id: string; name: string } | null> {
  const [r] = await db()<{ id: string; name: string }[]>`
    SELECT o.id, o.name
    FROM fleet f JOIN fleet o ON o.id <> f.id AND o.is_active AND o.load_geofence_id = f.load_geofence_id
    WHERE f.id = ${id} LIMIT 1`
  return r ?? null
}

export async function fleetTruckIds(id: string, sql: Db | Tx = db()): Promise<string[]> {
  const rows = await sql<{ unitId: string }[]>`
    SELECT unit_id FROM fleet_assignment WHERE fleet_id = ${id} AND ended_at IS NULL`
  return rows.map((r) => r.unitId)
}
