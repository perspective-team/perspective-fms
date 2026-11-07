/**
 * Sesi operator tablet di sisi worker: atribusi operator ke unit dan penutupan otomatis sesi yang ditinggal
 * (tablet sepi sesudah shift selesai). Penutupan memakai `closeSessionWithSummary` dari @fms/db, sama dengan web.
 */
import { closeSessionWithSummary, type Db, type OpenSessionRow, openSessions } from '@fms/db'
import { NO_OPERATOR_REASON, sessionTimedOut, shiftByDate } from '@fms/domain'
import { KEYS, parseTabletSeen, type SessionSummary } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'

/** Alasan Standby untuk unit yang ditinggal operator: "Tidak ada operator" (sumbernya `@fms/domain`). */
export { NO_OPERATOR_REASON }

/** Bagian state unit worker yang menentukan operator mana yang dicatat untuk unit itu. */
export type SessionAttribution = {
  /** operator yang login di tablet (menimpa roster default) */
  sessionOperatorId?: string | null
  /** unit ditahan tanpa operator (sesi ditutup): tidak ada atribusi sampai login baru atau demo reset */
  noOperator?: boolean
  /** operator simulasi yang sedang login (sesi `source = 'sim'`); atribusi tetap roster, cuma untuk `loggedIn` */
  simOperatorId?: string | null
}

/** Operator yang sedang login di unit: sesi tablet didahulukan, lalu sesi simulasi. */
export function loggedInOperator(u: {
  sessionOperatorId?: string | null
  simOperatorId?: string | null
}): string | null {
  return u.sessionOperatorId || u.simOperatorId || null
}

/**
 * Terapkan event `operator_session` ke unit: ada operator = dipakai, null + `hold` = ditahan tanpa operator,
 * null tanpa `hold` = simulator mengambil alih lagi (kembali ke roster).
 */
export function applySessionEvent(
  u: SessionAttribution,
  e: { operatorId: string | null; hold?: boolean },
): void {
  if (e.operatorId) {
    u.sessionOperatorId = e.operatorId
    u.noOperator = false
  } else if (e.hold) {
    u.sessionOperatorId = null
    u.noOperator = true
  } else {
    u.sessionOperatorId = null
    u.noOperator = false
  }
}

export type TimedOutSession = { session: OpenSessionRow; summary: SessionSummary }

/**
 * Tutup sesi terbuka yang sudah lewat batas timeout (shift selesai + 2 jam, tablet sepi 30 menit jam dinding).
 * Alasan `timeout`, HM akhir kosong. `lastSeen.wall` untuk cek sepi, `lastSeen.sim` untuk memotong jendela kerja.
 */
export async function closeTimedOutSessions(deps: {
  sql: Db
  redis: Redis
  simNow: Date
  wallNowMs: number
}): Promise<TimedOutSession[]> {
  const { sql, redis, simNow, wallNowMs } = deps
  const closed: TimedOutSession[] = []
  // sesi simulasi ditutup sendiri di jam selesai shift-nya (`closeEndedSimSessions`), bukan timeout tablet
  for (const session of await openSessions(sql, { source: 'tablet' })) {
    const shiftEnd = shiftByDate(session.shiftDate, session.shiftCode).end
    const seen = parseTabletSeen(await redis.get(KEYS.tabletSeen(session.id)))
    if (!sessionTimedOut({ shiftEnd, simNow, lastSeenMs: seen?.wallMs ?? null, wallNowMs })) continue
    const res = await closeSessionWithSummary(sql, {
      session,
      at: simNow,
      reason: 'timeout',
      hm: null,
      hmSource: null,
      lastSeenAt: seen?.sim ?? null,
    })
    if (res.closed) closed.push({ session, summary: res.summary })
  }
  return closed
}
