import 'server-only'
import { type Db, insertAlert, type NewAlert } from '@fms/db'
import type { AlertLite } from '@fms/shared'
import { db } from '../../db'

export type SyncKind = 'status' | 'breakdown' | 'message'
export type SyncOutcome = {
  /** applied = berlaku; recorded = cuma catatan; rejected = ditolak */
  outcome: 'applied' | 'recorded' | 'rejected'
  code: string | null
  /** alasan untuk operator. null = tidak perlu ditampilkan (berlaku, atau diganti kiriman operator sendiri) */
  message: string | null
}

/** Hasil kiriman yang sudah pernah diterima. */
export async function savedOutcome(sessionId: number, clientId: string): Promise<SyncOutcome | null> {
  const [r] = await db()<SyncOutcome[]>`
    SELECT outcome, code, message FROM tablet_sync WHERE session_id = ${sessionId} AND client_id = ${clientId}`
  return r ?? null
}

/**
 * Simpan hasil sekali. Dua request untuk kiriman yang sama: hasil pertama yang berlaku. `alert` dibuat di transaksi yang
 * sama dan cuma oleh yang pertama, jadi tidak hilang dan tidak kembar.
 */
export async function saveOutcome(
  p: {
    sessionId: number
    clientId: string
    kind: SyncKind
    payload: unknown
    at: Date
    receivedAt: Date
  } & SyncOutcome,
  alert?: NewAlert | null,
): Promise<AlertLite | null> {
  return db().begin(async (tx) => {
    const saved = await tx`
    INSERT INTO tablet_sync (session_id, client_id, kind, payload, at, received_at, outcome, code, message)
    VALUES (${p.sessionId}, ${p.clientId}, ${p.kind}, ${tx.json(p.payload as never)}, ${p.at}, ${p.receivedAt},
            ${p.outcome}, ${p.code}, ${p.message})
    ON CONFLICT (session_id, client_id) DO NOTHING RETURNING client_id`
    return alert && saved.length > 0 ? insertAlert(tx as unknown as Db, alert) : null
  })
}

/** Control room sudah tahu unit ini rusak: ada breakdown yang masih terbuka, atau dilaporkan / selesai sesudah `at`. */
export async function breakdownKnown(unitId: string, at: Date): Promise<boolean> {
  const [r] = await db()`
    SELECT 1 FROM breakdown
    WHERE unit_id = ${unitId} AND (resolved_at IS NULL OR resolved_at > ${at} OR reported_at > ${at}) LIMIT 1`
  return !!r
}

export async function breakdownCategory(code: string) {
  const [r] = await db()<{ name: string; safetyAlert: boolean }[]>`
    SELECT name, safety_alert FROM breakdown_category WHERE code = ${code}`
  return r ?? null
}

/** Operator sudah mengirim status atau breakdown lain yang lebih baru di sesi ini, dan itu yang berlaku. */
export async function newerOwnStatus(sessionId: number, at: Date): Promise<boolean> {
  const [r] = await db()`
    SELECT 1 FROM tablet_sync
    WHERE session_id = ${sessionId} AND kind IN ('status', 'breakdown') AND outcome = 'applied' AND at > ${at} LIMIT 1`
  return !!r
}

/**
 * Status unit berubah dari luar kiriman ini sesudah `at`: breakdown dilaporkan atau selesai, atau status diset lewat
 * control room atau tombol lain di tablet (breakdown: cuma control room). Potongan baris karena ganti aktivitas atau ganti shift menyimpan `source`
 * yang sama, jadi yang dihitung cuma baris yang isinya beda dari status sebelum `at`. Offline bukan perubahan status.
 * `own` = isi kiriman ini: kalau sudah berlaku lewat kiriman langsung yang balasannya hilang (jam server, jadi sedikit
 * lebih baru dari jam tekan), itu bukan perubahan dari luar.
 */
export async function statusChangedAfter(
  unitId: string,
  at: Date,
  own: { breakdownBy: string } | { status: string; reasonCode: string | null },
): Promise<boolean> {
  const sql = db()
  const breakdown = 'breakdownBy' in own
  const [status, reasonCode] = breakdown ? ['breakdown', null] : [own.status, own.reasonCode]
  const [r] = await sql`
    WITH prev AS (
      SELECT status, reason_code FROM unit_state_log
      WHERE unit_id = ${unitId} AND started_at <= ${at} AND status <> 'offline'
      ORDER BY started_at DESC LIMIT 1)
    SELECT 1 WHERE EXISTS (
        SELECT 1 FROM breakdown WHERE unit_id = ${unitId} AND (resolved_at > ${at} OR (reported_at > ${at}
          AND (source = 'tablet' AND operator_id = ${breakdown ? own.breakdownBy : null}::text) IS NOT TRUE)))
      OR EXISTS (
        SELECT 1 FROM unit_state_log l
        WHERE l.unit_id = ${unitId} AND l.started_at > ${at} AND l.source IN ${sql(breakdown ? ['dispatcher'] : ['dispatcher', 'tablet'])} AND l.status <> 'offline'
          AND NOT (l.status = ${status} AND l.reason_code IS NOT DISTINCT FROM ${reasonCode}::text)
          AND NOT EXISTS (SELECT 1 FROM prev p
                          WHERE p.status = l.status AND p.reason_code IS NOT DISTINCT FROM l.reason_code))`
  return !!r
}
