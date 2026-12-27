/** SQL sesi operator tablet (dipakai web & worker): ringkasan, daftar sesi terbuka, penutupan, HM akhir susulan. */
import { shiftByDate, workWindowEnd } from '@fms/domain'
import {
  HAULER_CLASSES,
  isHauler,
  type SessionEndReason,
  type SessionSource,
  type SessionSummary,
  type SessionUnitKind,
  type ShiftCode,
  type UnitStatus,
} from '@fms/shared'
import type { Db } from '../client'

export type OpenSessionRow = {
  id: number
  unitId: string
  operatorId: string
  shiftDate: string
  shiftCode: ShiftCode
  loginAt: Date
  hmLogin: number | null
  source: SessionSource
}

/** Aturan yang sama dengan `unitKind` (SQL), untuk kode yang sudah memegang role dan class unit (seed). */
export function unitKindOf(role: string | null, cls: string): SessionUnitKind {
  if (role === 'loader') return 'loader'
  if (role === null && isHauler(cls)) return 'hauler'
  return 'support'
}

/** P2H sesi operator simulasi: selalu lolos, tanpa daftar poin (daftar P2H ada di apps/web). */
export function simP2h(at: Date) {
  return {
    items: {},
    reasons: {},
    hm: null,
    note: null,
    at: at.toISOString(),
    failed: [] as string[],
    source: 'sim' as const,
  }
}

/**
 * Jenis unit untuk ringkasan: `role = 'loader'` jadi loader, tanpa role dan class hauler (`HAULER_CLASSES`) jadi hauler,
 * sisanya (dozer, grader, water/fuel truck, kendaraan ringan, unit tidak dikenal) support.
 */
export async function unitKind(sql: Db, unitId: string): Promise<SessionUnitKind> {
  const [row] = await sql<{ kind: SessionUnitKind }[]>`
    SELECT CASE
             WHEN role = 'loader' THEN 'loader'
             WHEN role IS NULL AND class = ANY(${HAULER_CLASSES}::text[]) THEN 'hauler'
             ELSE 'support'
           END AS kind
    FROM unit WHERE id = ${unitId}`
  return row?.kind ?? 'support'
}

export type SessionSummaryParams = {
  unitId: string
  from: Date
  to: Date
  hmStart: number | null
  hmEnd: number | null
}

export type TabletRitase = { operatorDay: number; operatorShift: number; unitDay: number }

/**
 * Ritase valid untuk tablet (permintaan klien 24 Des): operator ini sehari produksi dan di shift itu, di unit mana pun,
 * plus total unit sehari. Hari dan shift = waktu buang (`cycle.shift_date/shift_code`), jadi reset jam 06.00, bukan
 * tengah malam. Dipakai state tablet dan event `cycle` worker supaya angkanya tidak pernah beda.
 */
export async function tabletRitase(
  sql: Db,
  p: { operatorId: string | null; unitId: string; shiftDate: string; shiftCode: string },
): Promise<TabletRitase> {
  const [r] = await sql<TabletRitase[]>`
    SELECT count(*) FILTER (WHERE operator_id = ${p.operatorId})::int AS operator_day,
           count(*) FILTER (WHERE operator_id = ${p.operatorId} AND shift_code = ${p.shiftCode})::int AS operator_shift,
           count(*) FILTER (WHERE unit_id = ${p.unitId})::int AS unit_day
    FROM cycle
    WHERE shift_date = ${p.shiftDate} AND status <> 'suspect'
      AND (operator_id = ${p.operatorId} OR unit_id = ${p.unitId})`
  return r ?? { operatorDay: 0, operatorShift: 0, unitDay: 0 }
}

/**
 * Ringkasan sesi untuk rentang `[from, to]`: detik per status (dipotong rentang, interval terbuka dihitung
 * sampai `to`), jumlah cycle valid dan produksi per material (cycle dengan `load_end_at` di `[from, to)`).
 * Hauler dihitung dari `cycle.unit_id`, loader dari `cycle.loader_unit_id`, support tidak punya ritase (null).
 */
export async function sessionSummary(sql: Db, params: SessionSummaryParams): Promise<SessionSummary> {
  // akhir rentang tidak boleh sebelum awal (mis. terakhir aktif lebih awal dari login): jepit ke awal
  // supaya durasi dan detik per status tidak pernah negatif
  const p = params.to.getTime() < params.from.getTime() ? { ...params, to: params.from } : params
  const kind = await unitKind(sql, p.unitId)

  const statusRows = await sql<{ status: UnitStatus; secs: number }[]>`
    SELECT status,
           round(sum(extract(epoch FROM (least(coalesce(ended_at, ${p.to}::timestamptz), ${p.to}::timestamptz)
                                         - greatest(started_at, ${p.from}::timestamptz)))))::int AS secs
    FROM unit_state_log
    WHERE unit_id = ${p.unitId}
      AND started_at < ${p.to}::timestamptz
      AND coalesce(ended_at, ${p.to}::timestamptz) > ${p.from}::timestamptz
    GROUP BY status`
  const statusSeconds: SessionSummary['statusSeconds'] = {}
  for (const r of statusRows) statusSeconds[r.status] = r.secs

  let cycles: number | null = null
  let production: SessionSummary['production'] = null
  if (kind !== 'support') {
    const owner = kind === 'hauler' ? sql`c.unit_id = ${p.unitId}` : sql`c.loader_unit_id = ${p.unitId}`
    const rows = await sql<{ material: string; qty: number; unit: string; n: number }[]>`
      SELECT c.material_code AS material, sum(c.payload) AS qty, m.unit, count(*) AS n
      FROM cycle c
      JOIN material m ON m.code = c.material_code
      WHERE ${owner}
        AND c.status <> 'suspect'
        AND c.load_end_at >= ${p.from}::timestamptz
        AND c.load_end_at < ${p.to}::timestamptz
      GROUP BY c.material_code, m.unit
      ORDER BY c.material_code`
    cycles = rows.reduce((a, r) => a + r.n, 0)
    production = rows.map((r) => ({ material: r.material, qty: r.qty, unit: r.unit }))
  }

  return {
    workSeconds: Math.max(0, Math.round((p.to.getTime() - p.from.getTime()) / 1000)),
    statusSeconds,
    cycles,
    production,
    unitKind: kind,
    hmStart: p.hmStart,
    hmEnd: p.hmEnd,
  }
}

/**
 * HM terbesar unit dari semua sesi lain (selain `excludeSessionId`): terbesar dari HM awal dan HM akhir, nilai
 * kosong diabaikan. Sesi yang tidak sempat P2H (HM kosong) tidak menyembunyikan HM sesi yang lebih lama.
 * HM dibetulkan control room (`unit.hm_set`): angka itu jadi awal baru, HM sesi yang dicatat sebelumnya diabaikan.
 */
export async function unitMaxHm(
  sql: Db,
  p: { unitId: string; excludeSessionId: number },
): Promise<number | null> {
  const [row] = await sql<{ hm: number | null }[]>`
    SELECT greatest(u.hm_set, max(greatest(
             CASE WHEN u.hm_set_at IS NULL OR s.login_at >= u.hm_set_at THEN s.hm_login END,
             CASE WHEN u.hm_set_at IS NULL OR s.logout_at >= u.hm_set_at THEN s.hm_logout END))) AS hm
    FROM unit u LEFT JOIN operator_session s
      ON s.unit_id = u.id AND s.id <> ${p.excludeSessionId} AND s.source = 'tablet'
    WHERE u.id = ${p.unitId} GROUP BY u.id`
  return row?.hm ?? null
}

/**
 * Sesi yang belum ditutup (`logout_at IS NULL`). Filter `unitId` dan `operatorId` digabung dengan OR,
 * `source` di-AND dengan hasilnya.
 */
export async function openSessions(
  sql: Db,
  filter: { unitId?: string; operatorId?: string; source?: SessionSource } = {},
): Promise<OpenSessionRow[]> {
  const conds = []
  if (filter.unitId !== undefined) conds.push(sql`unit_id = ${filter.unitId}`)
  if (filter.operatorId !== undefined) conds.push(sql`operator_id = ${filter.operatorId}`)
  const [first, ...rest] = conds
  const where = first ? sql`AND (${rest.reduce((acc, c) => sql`${acc} OR ${c}`, first)})` : sql``
  const bySource = filter.source !== undefined ? sql`AND source = ${filter.source}` : sql``
  return sql<OpenSessionRow[]>`
    SELECT id, unit_id, operator_id, shift_date, shift_code, login_at, hm_login, source
    FROM operator_session
    WHERE logout_at IS NULL ${where} ${bySource}
    ORDER BY login_at, id`
}

const SESSION_COLS = 'id, unit_id, operator_id, shift_date, shift_code, login_at, hm_login, source'

/**
 * Buka sesi operator simulasi (ditulis worker dari event `sim_operator_session`). Idempoten:
 * (1) unit atau operator dipegang sesi tablet -> null; (2) sesi sim (unit, operator) yang masih terbuka atau
 * dengan `login_at` sama sudah ada -> dipakai (`created: false`); (3) sesi sim lain yang terbuka di unit itu atau
 * milik operator itu ditutup `replaced` di `at`; (4) sesi baru tanpa HM, P2H lolos.
 */
export async function openSimSession(
  sql: Db,
  p: { unitId: string; operatorId: string; at: Date; shiftDate: string; shiftCode: ShiftCode },
): Promise<{ id: number; created: boolean; operatorName: string } | null> {
  const [op] = await sql<
    { name: string }[]
  >`SELECT full_name AS name FROM operator WHERE id = ${p.operatorId}`
  if (!op) return null
  const open = await openSessions(sql, { unitId: p.unitId, operatorId: p.operatorId })
  if (open.some((s) => s.source === 'tablet')) return null
  const [same] = await sql<{ id: number }[]>`
    SELECT id FROM operator_session
    WHERE source = 'sim' AND unit_id = ${p.unitId} AND operator_id = ${p.operatorId}
      AND (logout_at IS NULL OR login_at = ${p.at})
    ORDER BY (logout_at IS NULL) DESC, id DESC
    LIMIT 1`
  if (same) return { id: same.id, created: false, operatorName: op.name }
  for (const s of open) {
    await closeSessionWithSummary(sql, {
      session: s,
      at: p.at,
      reason: 'replaced',
      hm: null,
      hmSource: null,
      lastSeenAt: null,
    })
  }
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login, p2h, source)
    VALUES (${p.unitId}, ${p.operatorId}, ${p.shiftDate}, ${p.shiftCode}, ${p.at}, NULL,
            ${sql.json(simP2h(p.at) as never)}, 'sim')
    RETURNING id`
  if (!row) return null
  return { id: row.id, created: true, operatorName: op.name }
}

/** Tutup sesi sim terbuka (unit, operator) dengan `shift_end`, tanpa HM. Null kalau tidak ada yang terbuka. */
export async function closeSimSession(
  sql: Db,
  p: { unitId: string; operatorId: string; at: Date },
): Promise<OpenSessionRow | null> {
  const [s] = await sql<OpenSessionRow[]>`
    SELECT ${sql.unsafe(SESSION_COLS)} FROM operator_session
    WHERE source = 'sim' AND logout_at IS NULL AND unit_id = ${p.unitId} AND operator_id = ${p.operatorId}
    ORDER BY login_at DESC, id DESC
    LIMIT 1`
  if (!s) return null
  const r = await closeSessionWithSummary(sql, {
    session: s,
    at: p.at,
    reason: 'shift_end',
    hm: null,
    hmSource: null,
    lastSeenAt: null,
  })
  return r.closed ? s : null
}

/**
 * Sesi sim yang masih terbuka padahal shift-nya sudah selesai (simulator berhenti, event logout hilang):
 * ditutup `shift_end` di jam selesai shift itu. Mengembalikan sesi yang berhasil ditutup.
 */
export async function closeEndedSimSessions(sql: Db, p: { now: Date }): Promise<OpenSessionRow[]> {
  const open = await openSessions(sql, { source: 'sim' })
  const out: OpenSessionRow[] = []
  for (const s of open) {
    const end = shiftByDate(s.shiftDate, s.shiftCode).end
    if (end.getTime() > p.now.getTime()) continue
    const r = await closeSessionWithSummary(sql, {
      session: s,
      at: end,
      reason: 'shift_end',
      hm: null,
      hmSource: null,
      lastSeenAt: null,
    })
    if (r.closed) out.push(s)
  }
  return out
}

/**
 * Tutup satu sesi. Hanya menyentuh baris yang masih terbuka, jadi dua penutupan yang berebut tidak saling timpa.
 * True kalau baris ini yang berhasil menutup.
 */
export async function closeSessionRow(
  sql: Db,
  p: {
    id: number
    at: Date
    reason: SessionEndReason
    hm: number | null
    hmSource: 'operator' | 'system' | null
    summary: SessionSummary
  },
): Promise<boolean> {
  const rows = await sql<{ id: number }[]>`
    UPDATE operator_session
    SET logout_at = ${p.at}, end_reason = ${p.reason}, hm_logout = ${p.hm}, hm_logout_source = ${p.hmSource},
        summary = ${sql.json(p.summary as never)}
    WHERE id = ${p.id} AND logout_at IS NULL
    RETURNING id`
  return rows.length > 0
}

/**
 * Tutup satu sesi lengkap dengan ringkasannya: jendela kerja dari `workWindowEnd` (sebab selain `shift_end`
 * dipotong di tablet terakhir aktif), ringkasan dari login sampai akhir jendela, lalu `closeSessionRow`.
 * Dipakai web (shift selesai, login pengganti) dan worker (timeout). `closed` false kalau sesi sudah tertutup
 * lebih dulu oleh yang lain; `summary` tetap dikembalikan.
 */
export async function closeSessionWithSummary(
  sql: Db,
  p: {
    session: OpenSessionRow
    at: Date
    reason: SessionEndReason
    hm: number | null
    hmSource: 'operator' | 'system' | null
    lastSeenAt: Date | null
  },
): Promise<{ closed: boolean; summary: SessionSummary }> {
  const to = workWindowEnd({ reason: p.reason, logoutAt: p.at, lastSeenAt: p.lastSeenAt })
  const summary = await sessionSummary(sql, {
    unitId: p.session.unitId,
    from: p.session.loginAt,
    to,
    hmStart: p.session.hmLogin,
    hmEnd: p.hm,
  })
  const closed = await closeSessionRow(sql, {
    id: p.session.id,
    at: p.at,
    reason: p.reason,
    hm: p.hm,
    hmSource: p.hmSource,
    summary,
  })
  return { closed, summary }
}

/**
 * Operator berikutnya mengisi HM awal: kalau sesi terakhir unit itu (selain `currentSessionId`) ditutup oleh
 * `replaced`, `timeout`, atau `shift_end` tanpa angka HM (unit belum punya HM sama sekali) dan HM akhirnya masih kosong, HM tersebut dipakai sebagai HM akhirnya.
 * Sesi di shift yang sudah ditutup control room tidak disentuh.
 * Mengembalikan id sesi yang diisi, atau null kalau tidak ada yang perlu diisi.
 */
export async function fillMissingHmEnd(
  sql: Db,
  p: { unitId: string; currentSessionId: number; hm: number },
): Promise<number | null> {
  const [row] = await sql<{ id: number }[]>`
    WITH last AS (
      SELECT id FROM operator_session
      WHERE unit_id = ${p.unitId} AND id <> ${p.currentSessionId} AND logout_at IS NOT NULL
        AND source = 'tablet'
      ORDER BY login_at DESC, id DESC
      LIMIT 1
    )
    UPDATE operator_session s
    SET hm_logout = ${p.hm}, hm_logout_source = 'next_operator',
        summary = jsonb_set(coalesce(s.summary, '{}'::jsonb), '{hmEnd}', to_jsonb(${p.hm}::numeric))
    FROM last
    WHERE s.id = last.id AND s.hm_logout IS NULL AND s.end_reason IN ('replaced', 'timeout', 'shift_end')
      AND NOT EXISTS (SELECT 1 FROM shift_close c WHERE c.shift_date = s.shift_date AND c.shift_code = s.shift_code)
    RETURNING s.id`
  return row?.id ?? null
}
