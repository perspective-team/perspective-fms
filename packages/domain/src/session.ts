/**
 * Aturan sesi tablet operator (murni, tanpa IO): login awal, HM akhir, timeout sesi.
 * Dipakai web dan worker. Semua angka menit/jam ada di sini, jangan hardcode di tempat lain.
 */
import type { SessionEndReason, ShiftCode } from '@fms/shared'
import { type ShiftInfo, shiftAt, shiftByDate } from './shift'

/** Login boleh mulai sekian menit sebelum shift berikutnya dan dihitung ke shift itu. */
export const EARLY_LOGIN_MIN = 60
/** Sesi ditutup otomatis sekian menit sesudah shift selesai (kalau tablet sudah sepi). */
export const SESSION_TIMEOUT_AFTER_SHIFT_MIN = 120
/** Tablet dianggap sepi kalau tidak terlihat selama sekian menit (jam dinding). */
export const TABLET_IDLE_MIN = 30
/** Pengingat "shift hampir selesai" muncul sekian menit sebelum shift berakhir. */
export const SHIFT_REMINDER_MIN = 15
/** Selisih HM akhir vs HM awal boleh melebihi jam kerja sebanyak ini sebelum ditandai besar. */
export const HM_GAP_TOLERANCE_H = 1
/** Lama modal notifikasi tablet tampil sebelum tertutup sendiri (pesan dispatcher tidak pernah tertutup sendiri). */
export const TOAST_MS = 5000
/**
 * Lama popup broadcast tampil sebelum tertutup sendiri (Abel 20 Des): garis di atas popup terisi penuh selama ini,
 * lalu popup hilang dan dianggap sudah dibaca. Operator boleh menutup lebih cepat dengan Mengerti.
 */
export const BROADCAST_MS = 10_000
/** Jumlah notifikasi maksimal di antrean modal tablet (pesan dispatcher tidak pernah dibuang). */
export const TOAST_MAX = 3

const MIN_MS = 60_000

export type Crew = 'A' | 'B'

/** Crew yang bertugas di sebuah shift: siang crew A, malam crew B (sama dengan simulator). */
export function crewOfShift(code: ShiftCode): Crew {
  return code === 'DS' ? 'A' : 'B'
}

/** True kalau shift berikutnya mulai dalam EARLY_LOGIN_MIN (jendela login lebih awal). */
export function inEarlyLoginWindow(at: Date): boolean {
  const next = shiftAt(shiftAt(at).end)
  return next.start.getTime() - at.getTime() < EARLY_LOGIN_MIN * MIN_MS
}

/** Shift untuk sebuah login tanpa melihat crew: kalau shift berikutnya mulai dalam EARLY_LOGIN_MIN, pakai itu. */
export function shiftForLogin(at: Date): ShiftInfo {
  const current = shiftAt(at)
  return inEarlyLoginWindow(at) ? shiftAt(current.end) : current
}

/**
 * Shift milik sesi: di antara shift sekarang dan shift berikutnya (kalau mulai dalam EARLY_LOGIN_MIN), pilih yang
 * crew-nya sama dengan operator. Tidak ada yang cocok: shift sekarang.
 */
export function sessionShiftFor(p: {
  at: Date
  operatorCrew: Crew
  crewOf?: (code: ShiftCode) => Crew
}): ShiftInfo {
  const crewOf = p.crewOf ?? crewOfShift
  const current = shiftAt(p.at)
  if (crewOf(current.code) === p.operatorCrew || !inEarlyLoginWindow(p.at)) return current
  const next = shiftAt(current.end)
  return crewOf(next.code) === p.operatorCrew ? next : current
}

/**
 * Shift yang ritasenya ditampilkan tablet: yang paling baru dari shift sekarang dan shift milik sesi. Login lebih awal
 * menghitung shift yang dikerjakan nanti; satu login yang lanjut ke shift berikutnya ikut pindah.
 */
export function tabletShift(
  session: { shiftDate: string; shiftCode: ShiftCode } | null,
  now: Date,
): ShiftInfo {
  const current = shiftAt(now)
  if (!session) return current
  const own = shiftByDate(session.shiftDate, session.shiftCode)
  return own.start.getTime() > current.start.getTime() ? own : current
}

export type HmEndCheck =
  | { ok: false; code: 'below_start'; min: number }
  | { ok: true; gapHours: number; largeGap: boolean }

/**
 * Validasi HM akhir ketikan operator (kolomnya terisi [systemHm], Abel 16 Des): tidak boleh di bawah HM awal;
 * tandai selisih yang jauh lebih besar dari jam kerja.
 */
export function checkHmEnd(p: { hmEnd: number; hmStart: number | null; workSeconds: number }): HmEndCheck {
  if (p.hmStart === null) return { ok: true, gapHours: 0, largeGap: false }
  if (p.hmEnd < p.hmStart) return { ok: false, code: 'below_start', min: p.hmStart }
  // bulatkan ke 1 desimal (resolusi HM) supaya perbandingan 13,1 vs 13 stabil
  const gapHours = Math.round((p.hmEnd - p.hmStart) * 10) / 10
  return { ok: true, gapHours, largeGap: gapHours > p.workSeconds / 3600 + HM_GAP_TOLERANCE_H }
}

/**
 * HM yang dipakai sistem (meeting 11 Des: operator tidak mengetik HM). HM meter tidak pernah mundur, jadi
 * ambil yang terbesar dari angka yang ada (HM terakhir tercatat, HM telemetri, HM awal sesi), dibulatkan ke
 * resolusi HM 0,1 jam. null = unit belum punya angka HM sama sekali. Sejak 16 Des jadi isian awal kolom HM yang
 * boleh diganti operator, dan dipakai kalau tablet tidak mengirim HM.
 */
export function systemHm(...values: (number | null | undefined)[]): number | null {
  const ok = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  return ok.length === 0 ? null : Math.round(Math.max(...ok) * 10) / 10
}

/** Menit sesudah jam selesai shift (dibulatkan ke bawah, minimal 1 begitu lewat, tidak pernah "Lewat 0 mnt"). 0 kalau belum lewat. */
export function shiftOverdueMin(endsAt: Date, now: Date): number {
  const late = now.getTime() - endsAt.getTime()
  return late > 0 ? Math.max(1, Math.floor(late / MIN_MS)) : 0
}

/** Sudah lewat jam shift: tombol Shift selesai jadi merah. */
export function shiftOverdue(endsAt: Date, now: Date): boolean {
  return now.getTime() > endsAt.getTime()
}

/** Pengingat shift sudah waktunya: SHIFT_REMINDER_MIN sebelum jam selesai shift (dan sesudahnya). */
export function shiftReminderDue(endsAt: Date, now: Date): boolean {
  return now.getTime() >= endsAt.getTime() - SHIFT_REMINDER_MIN * MIN_MS
}

/** Sesi dianggap timeout: sudah lewat batas sesudah shift selesai DAN tablet sepi (atau tidak pernah terlihat). */
export function sessionTimedOut(p: {
  shiftEnd: Date
  simNow: Date
  lastSeenMs: number | null
  wallNowMs: number
}): boolean {
  const deadline = p.shiftEnd.getTime() + SESSION_TIMEOUT_AFTER_SHIFT_MIN * MIN_MS
  if (p.simNow.getTime() < deadline) return false
  return p.lastSeenMs === null || p.wallNowMs - p.lastSeenMs >= TABLET_IDLE_MIN * MIN_MS
}

/**
 * Umur maksimal satu login tablet: sampai shift SESUDAH shift sesinya selesai (dobel shift), ditambah jeda yang sama
 * dengan timeout worker. Lewat itu operator masuk lagi pakai PIN, walau halamannya terbuka terus.
 */
export function sessionExpiresAt(session: { shiftDate: string; shiftCode: ShiftCode }): Date {
  const next = shiftAt(shiftByDate(session.shiftDate, session.shiftCode).end)
  return new Date(next.end.getTime() + SESSION_TIMEOUT_AFTER_SHIFT_MIN * MIN_MS)
}

/** Akhir jendela kerja sesi: shift_end pakai waktu logout, sebab lain tidak boleh melewati terakhir tablet terlihat. */
export function workWindowEnd(p: {
  reason: SessionEndReason
  logoutAt: Date
  lastSeenAt: Date | null
}): Date {
  if (p.reason === 'shift_end' || p.lastSeenAt === null) return p.logoutAt
  return p.lastSeenAt.getTime() < p.logoutAt.getTime() ? p.lastSeenAt : p.logoutAt
}
