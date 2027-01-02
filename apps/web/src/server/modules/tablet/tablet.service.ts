import 'server-only'
import {
  assignmentFor,
  closeSessionWithSummary,
  type Db,
  fillMissingHmEnd,
  insertAlert,
  type OpenSessionRow,
  openSessions,
  p2hTemplateForUnit,
  sessionSummary,
  tabletRitase,
  unitKind,
} from '@fms/db'
import {
  type Crew,
  checkHmEnd,
  crewOfShift,
  type EdgeRef,
  fmtHmInput,
  fmtNumber,
  inEarlyLoginWindow,
  p2hAction,
  p2hAnswerGaps,
  p2hFindings,
  READY_REASON,
  type RouteStep,
  routeManeuvers,
  SHIFT_CHANGE_REASON,
  sessionExpiresAt,
  sessionShiftFor,
  shiftAt,
  shiftByDate,
  siteTimeZone,
  systemHm,
  tabletShift,
  tzLabel,
  workWindowEnd,
} from '@fms/domain'
import {
  KEYS,
  parseTabletSeen,
  type SessionEndReason,
  type SessionSummary,
  type UnitLive,
  type UnitStatus,
} from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { type FitAnswers, fitAlertTitle, fitRisks } from '@/lib/fit-check'
import { tr } from '@/lib/i18n'
import { type TabletSession, tabletSession } from '../../auth/session'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { readyRedis } from '../../redis-ready'
import { currentSite } from '../../site-context'
import { getBreakdown, openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import * as breakdowns from '../breakdowns/breakdowns.service'
import { listMessages } from '../chat/chat.repository'
import * as chat from '../chat/chat.service'
import { quickMessagesByKind } from '../master/master.service'
import { list as listMaterials } from '../materials/materials.repository'
import { photo as operatorPhoto } from '../operators/operators.service'
import { roadGraph, routeBetween } from '../routes/road-graph'
import { siteNow } from '../units/units.controller'
import { clearExpectedOperator, expectedOperator } from './expected-operator'
import {
  activeOrderRoute,
  crewOperatorsElsewhere,
  delayCodesForTablet,
  fitCheckDone,
  lockLogin,
  openSession,
  openSessionInfo,
  operatorForLogin,
  p2hInfo,
  reasonCategory,
  roster,
  rosterOperator,
  saveFitCheck,
  saveP2h,
  sessionInfo,
  tabletContext,
  tabletUnits,
  unitHasTablet,
} from './tablet.repository'
import { notifyAssignmentChanged, recordAssignmentAck } from './tablet-assignment'
import { holdUnit, notifyOperatorChanged, publishTabletStatus } from './tablet-hold'

async function live(unitId: string): Promise<UnitLive | null> {
  const raw = await redis().get(KEYS.liveUnit(unitId))
  return raw ? (JSON.parse(raw) as UnitLive) : null
}

/**
 * Catat tablet sesi ini masih aktif: jam dinding (`wall`, untuk cek tablet sepi) dan jam site/simulasi (`sim`,
 * sebanding dengan login_at/logout_at sesi, untuk memotong jendela kerja). Lihat `KEYS.tabletSeen`.
 */
export async function touchTablet(sessionId: number): Promise<void> {
  const value = JSON.stringify({ wall: Date.now(), sim: (await siteNow()).getTime() })
  await redis().set(KEYS.tabletSeen(sessionId), value, 'EX', 86400)
}

/**
 * Terakhir tablet sesi ini aktif: `wallMs` (epoch ms jam dinding) dan `sim` (jam site). Null kalau belum pernah
 * tercatat, rusak, atau masih format lama (angka polos tanpa jam simulasi, dianggap tidak ada).
 */
export async function lastSeen(sessionId: number): Promise<{ wallMs: number; sim: Date } | null> {
  return parseTabletSeen(await redis().get(KEYS.tabletSeen(sessionId)))
}

export function loginRequired(): AppError {
  return new AppError(
    401,
    'TABLET_LOGIN_REQUIRED',
    tr('Operator belum masuk di tablet ini. Pilih nama dan masukkan PIN.'),
  )
}

/**
 * Sesi yang masih boleh dipakai: barisnya terbuka di DB dan belum lewat umur maksimal login. null = masuk lagi pakai
 * PIN. Batasnya selalu dihitung dari baris DB, cookie tidak membawanya.
 */
export async function liveSession(sessionId: number) {
  const s = await openSessionInfo(sessionId)
  return s && (await siteNow()) <= sessionExpiresAt(s) ? s : null
}

/** Cookie tablet disimpan ulang paling sering sekali per jam, bukan di setiap request. */
const RENEW_AFTER_MS = 3_600_000

/** Sesi tablet yang valid (cookie milik site ini + `liveSession`). */
export async function requireTablet(): Promise<TabletSession> {
  const s = await tabletSession()
  // nomor sesi dihitung per site: sesi 12 di MBMA bukan sesi 12 di WBN
  const siteId = currentSite().id
  if (s.siteId !== siteId) throw loginRequired()
  if (!s.unitId || !s.operatorId || !s.sessionId) throw loginRequired()
  const open = await liveSession(s.sessionId)
  if (!open) throw loginRequired()
  await touchTablet(s.sessionId)
  // cookie cuma tahan 13 jam sejak disimpan: diperpanjang selama sesinya masih berlaku (`liveSession` di atas), supaya
  // satu login yang lanjut ke shift 2 tidak terputus di tengah kerja. Operator nonaktif tidak diperpanjang.
  if (open.operatorActive && Date.now() - (s.renewedAt ?? 0) > RENEW_AFTER_MS) {
    s.renewedAt = Date.now()
    await s.save()
  }
  return { siteId, unitId: s.unitId, operatorId: s.operatorId, sessionId: s.sessionId }
}

/**
 * Tutup satu sesi dengan ringkasan. Jendela kerja memakai tablet terakhir aktif dari Redis (lihat
 * `closeSessionWithSummary`). `sql` bisa koneksi transaksi.
 */
export async function closeWithSummary(
  p: {
    session: OpenSessionRow
    at: Date
    reason: SessionEndReason
    hm: number | null
    hmSource: 'operator' | 'system' | null
  },
  sql: Db = db(),
): Promise<{ closed: boolean; summary: SessionSummary }> {
  const seen = await lastSeen(p.session.id)
  return closeSessionWithSummary(sql, { ...p, lastSeenAt: seen?.sim ?? null })
}

export async function units() {
  return tabletUnits()
}

export async function rosterFor(unitId: string) {
  if (!(await unitHasTablet(unitId))) throw Errors.notFound(tr('Tablet unit {0}', unitId))
  const now = await siteNow()
  const shift = shiftAt(now)
  const crew = crewOfShift(shift.code)
  // 60 menit sebelum shift berikutnya operator crew berikutnya sudah boleh login (sesinya dihitung shift itu)
  const crews: Crew[] = inEarlyLoginWindow(now) ? ['A', 'B'] : [crew]
  const expectedId = await expectedOperator(unitId)
  const [operators, others, expected] = await Promise.all([
    roster(unitId, crews),
    crewOperatorsElsewhere(unitId, crews),
    expectedId ? rosterOperator(expectedId) : null,
  ])
  // zona site ikut di layar masuk (sebelum ada sesi) supaya jam di tablet Android sudah benar sejak awal
  return {
    shiftName: shift.name,
    crew,
    /** dipilih control room: baris pertama, langsung terpilih di layar masuk */
    expected: expected?.id ?? null,
    operators: expected ? [expected, ...operators.filter((o) => o.id !== expected.id)] : operators,
    others,
    timeZone: siteTimeZone(),
    tzLabel: tzLabel(),
  }
}

/**
 * Foto untuk daftar nama layar login (belum ada sesi): cuma operator yang tampil di daftar unit ini,
 * jadi tablet tidak bisa mengambil foto operator lain di site.
 */
export async function rosterPhoto(unitId: string, operatorId: string) {
  const r = await rosterFor(unitId)
  if (![...r.operators, ...r.others].some((o) => o.id === operatorId))
    throw Errors.notFound(tr('Foto operator {0}', operatorId))
  return operatorPhoto(operatorId)
}

export const PIN_MAX_FAILS = 5
export const PIN_COOLDOWN_S = 30

const pinCooldown = (seconds: number) =>
  new AppError(
    429,
    'PIN_COOLDOWN',
    tr(
      'PIN salah {0} kali. Tunggu {1} detik lalu coba lagi, atau hubungi pengawas.',
      String(PIN_MAX_FAILS),
      String(seconds),
    ),
  )

// PIN salah tidak mengunci permanen (keputusan Abel 8 Nov, operator tidak boleh tertahan lama di luar unit), tapi
// 5x salah per operator = jeda 30 detik supaya PIN 4 digit tidak bisa ditebak otomatis. Redis mati = tanpa batas.
export async function login(unitId: string, operatorId: string, pin: string) {
  if (!(await unitHasTablet(unitId))) throw Errors.notFound(tr('Tablet unit {0}', unitId))
  const failKey = KEYS.tabletPinFails(operatorId)
  const r = readyRedis()
  // dihitung sebelum PIN dicocokkan: tebakan yang dikirim bersamaan tidak bisa melewati batas
  const n = r
    ? await r
        .multi()
        .incr(failKey)
        .expire(failKey, PIN_COOLDOWN_S, 'NX')
        .exec()
        .then((res) => Number(res?.[0]?.[1] ?? 0))
        .catch((err) => {
          logger.warn({ err }, 'batas PIN dilewati: redis menolak')
          return 0
        })
    : 0
  if (r && n > PIN_MAX_FAILS) {
    const ttl = await r.ttl(failKey).catch(() => PIN_COOLDOWN_S)
    throw pinCooldown(ttl > 0 ? ttl : PIN_COOLDOWN_S)
  }
  const op = await operatorForLogin(operatorId)
  const valid = op?.pinHash ? await bcrypt.compare(pin, op.pinHash) : false
  if (!op?.isActive || !valid) {
    // jeda dihitung dari PIN salah terakhir; yang ditolak selama jeda (di atas) tidak memperpanjangnya
    await r?.expire(failKey, PIN_COOLDOWN_S).catch(() => {})
    if (n >= PIN_MAX_FAILS) throw pinCooldown(PIN_COOLDOWN_S)
    throw new AppError(
      401,
      'INVALID_PIN',
      n > 0
        ? tr('PIN salah, sisa {0} kali.', String(PIN_MAX_FAILS - n))
        : tr('PIN salah. Coba lagi, atau hubungi pengawas kalau lupa PIN.'),
    )
  }
  await r?.del(failKey).catch(() => {})
  const at = await siteNow()
  const shift = sessionShiftFor({ at, operatorCrew: op.crew })
  // satu sesi aktif per unit dan per operator: sesi lama ditutup "replaced" dengan ringkasan, lalu sesi baru dibuka
  const { sessionId, replaced } = await db().begin(async (tx) => {
    const sql = tx as unknown as Db
    await lockLogin(sql, unitId, operatorId)
    const stale = await openSessions(sql, { unitId, operatorId })
    const closed: OpenSessionRow[] = []
    for (const old of stale) {
      const r = await closeWithSummary(
        { session: old, at, reason: 'replaced', hm: null, hmSource: null },
        sql,
      )
      if (r.closed) closed.push(old)
    }
    const id = await openSession(
      { unitId, operatorId, shiftDate: shift.shiftDate, shiftCode: shift.code, at },
      sql,
    )
    return { sessionId: id, replaced: closed }
  })
  await touchTablet(sessionId)
  await clearExpectedOperator(unitId)
  // operator pindah dari unit lain: unit lama yang dipegang tablet ditahan seperti Shift selesai (di unit yang
  // sama, login baru yang memegang). Sesi simulasi di unit lain cuma ditutup: simulator tetap menjalankan unitnya.
  const others = replaced.filter((r) => r.unitId !== unitId)
  const heldUnits = new Set(others.filter((r) => r.source === 'tablet').map((r) => r.unitId))
  const simUnits = new Set(
    others.filter((r) => r.source === 'sim' && !heldUnits.has(r.unitId)).map((r) => r.unitId),
  )
  for (const other of heldUnits) await holdUnit({ unitId: other, actor: operatorId, at })
  for (const other of simUnits) {
    await publishOps({
      type: 'operator_session',
      ts: at.toISOString(),
      actor: operatorId,
      unitId: other,
      operatorId: null,
      sessionId: null,
    })
    await notifyOperatorChanged({ unitId: other, at })
  }
  const s = await tabletSession()
  s.siteId = currentSite().id
  s.unitId = unitId
  s.operatorId = operatorId
  s.sessionId = sessionId
  s.renewedAt = Date.now()
  await s.save()
  await publishOps({
    type: 'operator_session',
    ts: at.toISOString(),
    actor: operatorId,
    unitId,
    operatorId,
    sessionId,
  })
  // operator asli memegang unit: operator tiruan simulator berhenti mengambil aksi
  await sendSim({ cmd: 'tablet', unitId, attached: true })
  // login = Standby "Ganti shift & P2H": truk ditahan selama operator mengisi P2H (breakdown dibiarkan)
  if (!(await openBreakdownForUnit(unitId))) {
    await publishTabletStatus({
      unitId,
      actor: operatorId,
      at,
      status: 'standby',
      reasonCode: SHIFT_CHANGE_REASON,
    })
  }
  await notifyAssignmentChanged(unitId)
  await notifyOperatorChanged({ unitId, at, operatorId, operatorName: op.name, sessionId })
  return { unitId, operator: { id: op.id, name: op.name }, sessionId }
}

/**
 * Perbaikan selesai: sesi tablet unit ini ditutup 'repaired' supaya operator login lagi dan isi P2H dari awal
 * (keputusan 11 Nov, docs/14 T-5). Unit ditahan tanpa operator; statusnya (Standby due to Ready, S14) ditentukan
 * worker saat memproses `breakdown_updated` resolved, jadi fungsi ini wajib dipanggil SEBELUM event itu dikirim.
 * HM akhir sesi kosong: diisi dari HM awal login berikutnya (sama seperti sesi timeout).
 */
export async function endSessionsAfterRepair(p: {
  unitId: string
  at: Date
  actor: string
}): Promise<boolean> {
  const rows = (await openSessions(db(), { unitId: p.unitId })).filter((r) => r.source === 'tablet')
  let closed = false
  for (const row of rows) {
    const r = await closeWithSummary({ session: row, at: p.at, reason: 'repaired', hm: null, hmSource: null })
    closed ||= r.closed
  }
  if (!closed) return false
  await publishOps({
    type: 'operator_session',
    ts: p.at.toISOString(),
    actor: p.actor,
    unitId: p.unitId,
    operatorId: null,
    sessionId: null,
    hold: true,
  })
  await sendSim({ cmd: 'tablet', unitId: p.unitId, attached: false, hold: true })
  await notifyAssignmentChanged(p.unitId)
  await notifyOperatorChanged({ unitId: p.unitId, at: p.at })
  return true
}

/** Logout teknis (bukan Shift selesai): sesi ditutup 'logout' tanpa HM akhir, unit ditahan seperti Shift selesai. */
export async function logout() {
  const s = await tabletSession()
  // cookie site lain atau cookie lama tanpa siteId: jangan menutup sesi bernomor sama di sini, jangan mengeluarkan tablet site itu
  if (s.siteId !== currentSite().id) return { loggedOut: true }
  if (s.sessionId && s.unitId) {
    const row = (await openSessions(db(), { unitId: s.unitId })).find((r) => r.id === s.sessionId)
    if (row) {
      const at = await siteNow()
      const r = await closeWithSummary({ session: row, at, reason: 'logout', hm: null, hmSource: null })
      if (r.closed) await holdUnit({ unitId: row.unitId, actor: s.operatorId ?? 'tablet', at })
    }
  }
  s.destroy()
  return { loggedOut: true }
}

/** Sesi tablet ini yang masih terbuka di DB. Sudah tertutup (mis. ditutup login lain): 401 seperti `requireTablet`. */
async function openSessionOf(t: TabletSession): Promise<OpenSessionRow> {
  const row = (await openSessions(db(), { unitId: t.unitId })).find((r) => r.id === t.sessionId)
  if (!row) throw loginRequired()
  return row
}

/** Ringkasan sesi sampai sekarang untuk modal Shift selesai (sesi belum ditutup). */
export async function shiftSummary(t: TabletSession) {
  const row = await openSessionOf(t)
  const now = await siteNow()
  const [summary, { prevHm }, materials, u] = await Promise.all([
    sessionSummary(db(), {
      unitId: row.unitId,
      from: row.loginAt,
      to: now,
      hmStart: row.hmLogin,
      hmEnd: null,
    }),
    p2hInfo(t.sessionId, t.unitId),
    listMaterials(),
    live(t.unitId),
  ])
  // shift milik sesi (bukan shift sekarang): operator yang lembur lewat jam ganti shift tetap melihat shift-nya sendiri
  const shift = shiftByDate(row.shiftDate, row.shiftCode)
  return {
    summary,
    loginAt: row.loginAt.toISOString(),
    endsAt: shift.end.toISOString(),
    shiftCode: shift.code,
    shiftName: shift.name,
    shiftDate: shift.shiftDate,
    hmStart: row.hmLogin,
    /** HM terakhir unit dari sesi lain: batas bawah HM akhir kalau sesi ini belum punya HM awal */
    prevHm,
    /** HM unit dari telemetri, untuk tombol "Pakai HM terakhir" */
    liveHm: u?.hm ?? null,
    /** HM akhir menurut sistem (sama dengan `unitHm`): isian awal kolom HM akhir, null = belum ada angka HM */
    hmEnd: systemHm(prevHm, u?.hm, row.hmLogin),
    /** kode material ke nama, supaya ringkasan menampilkan nama (summary cuma menyimpan kode) */
    materialNames: Object.fromEntries(materials.map((m) => [m.code, m.name])),
  }
}

/** HM unit menurut sistem: terbesar dari HM terakhir sesi lain, HM telemetri, dan HM awal sesi ini (meeting 11 Des). */
async function unitHm(t: TabletSession, hmLogin: number | null): Promise<number | null> {
  const [{ prevHm }, u] = await Promise.all([p2hInfo(t.sessionId, t.unitId), live(t.unitId)])
  return systemHm(prevHm, u?.hm, hmLogin)
}

/**
 * Shift selesai: HM akhir dari isian operator (kolomnya terisi HM sistem, operator mengganti kalau HM meter
 * berbeda, Abel 16 Des) atau dari sistem kalau tidak dikirim. Isian operator divalidasi (sesi tetap terbuka
 * kalau ditolak). Lalu tutup sesi dengan ringkasan, tahan unit (Standby S07 kecuali breakdown), dan hancurkan
 * cookie. Sesi yang sudah tertutup (ketuk dua kali): 401. Unit tanpa angka HM sama sekali dan tanpa isian tetap
 * bisa ditutup: HM akhir kosong, diisi HM awal operator berikutnya.
 */
export async function shiftEnd(t: TabletSession, typed?: number, confirmLargeGap = false) {
  const row = await openSessionOf(t)
  const at = await siteNow()
  const system = await unitHm(t, row.hmLogin)
  if (typed !== undefined) await checkTypedHmEnd(t, row, at, typed, confirmLargeGap)
  const hm = typed ?? system
  const { closed, summary } = await closeWithSummary({
    session: row,
    at,
    reason: 'shift_end',
    hm,
    hmSource: hmSourceOf(typed, system),
  })
  // ditutup pihak lain di antara cek dan tutup: sama seperti sesi yang sudah tertutup
  if (!closed) throw loginRequired()
  await holdUnit({ unitId: row.unitId, actor: t.operatorId, at })
  const op = await operatorForLogin(row.operatorId)
  await publishUi({
    type: 'shift_ended',
    data: { unitId: row.unitId, operatorName: op?.name ?? row.operatorId, at: at.toISOString() },
  })
  ;(await tabletSession()).destroy()
  return { summary }
}

/**
 * Sumber HM yang disimpan: isian operator yang beda dari angka sistem = 'operator', selain itu 'system'
 * (operator membiarkan isian awal). Tanpa angka sama sekali = null.
 */
function hmSourceOf(typed: number | undefined, system: number | null): 'operator' | 'system' | null {
  if (typed !== undefined) return system !== null && typed === system ? 'system' : 'operator'
  return system === null ? null : 'system'
}

/** Validasi HM akhir ketikan operator, aturan sama dengan sebelum 11 Des (`checkHmEnd`). */
async function checkTypedHmEnd(
  t: TabletSession,
  row: OpenSessionRow,
  at: Date,
  hm: number,
  confirmLargeGap: boolean,
) {
  // jam kerja sama dengan ringkasan: login sampai jam tutup (shift_end memakai jam tutup apa adanya)
  const end = workWindowEnd({ reason: 'shift_end', logoutAt: at, lastSeenAt: null })
  const workSeconds = Math.max(0, Math.round((end.getTime() - row.loginAt.getTime()) / 1000))
  // batas bawah: HM awal sesi ini, kalau belum ada HM terakhir unit dari sesi lain. Cek selisih besar butuh HM awal
  const prevHm = row.hmLogin === null ? (await p2hInfo(t.sessionId, t.unitId)).prevHm : null
  const check = checkHmEnd({ hmEnd: hm, hmStart: row.hmLogin ?? prevHm, workSeconds })
  if (!check.ok) {
    throw new AppError(
      400,
      'HM_BELOW_START',
      row.hmLogin !== null
        ? tr(
            'HM akhir {0} lebih kecil dari HM awal ({1}). Cek lagi angka di HM meter.',
            fmtHmInput(hm),
            fmtHmInput(check.min),
          )
        : tr(
            'HM akhir {0} lebih kecil dari HM terakhir unit ({1}). Cek lagi angka di HM meter.',
            fmtHmInput(hm),
            fmtHmInput(check.min),
          ),
    )
  }
  if (row.hmLogin !== null && check.largeGap && !confirmLargeGap) {
    throw new AppError(
      400,
      'HM_LARGE_GAP',
      tr(
        'Selisih HM {0} jam, padahal kerja {1} jam. Cek lagi HM meter, lalu konfirmasi.',
        fmtNumber(check.gapHours, 1),
        fmtNumber(workSeconds / 3600, 1),
      ),
    )
  }
}

export async function p2h(
  t: TabletSession,
  items: Record<string, boolean>,
  reasons: Partial<Record<string, string>>,
  note?: string,
  /** HM awal ketikan operator (kolom terisi HM sistem); kosong = HM sistem */
  typedHm?: number,
) {
  const crossed = Object.entries(items)
    .filter(([, ok]) => !ok)
    .map(([k]) => k)
  const noReason = crossed.filter((k) => !reasons[k])
  if (noReason.length > 0) {
    throw Errors.badRequest(
      tr('{0} poin ditandai X tanpa alasan. Tulis alasan tiap poin X dulu.', String(noReason.length)),
    )
  }
  // sekali per sesi: kirim ulang (respons hilang di LTE, ketuk dua kali) dapat jawaban yang sama tanpa efek
  // samping; menyimpan ulang akan menimpa HM awal dan menghentikan truk ke Siap
  const replay = async () => {
    const { failed: saved, warnings } = await p2hInfo(t.sessionId, t.unitId)
    let breakdownId = saved.length > 0 ? await openBreakdownForUnit(t.unitId) : null
    // kiriman pertama putus sesudah P2H tersimpan: breakdown-nya belum sempat dibuat
    if (saved.length > 0 && !breakdownId) {
      const form = await p2hTemplateForUnit(db(), t.unitId)
      breakdownId = await reportFailedP2h(
        t,
        p2hBreakdownNote(saved, reasons, (k) => form?.items.find((i) => i.key === k)?.label ?? k),
      )
    }
    return { ok: saved.length === 0, failed: saved, warnings, breakdownId }
  }
  const { done, prevHm } = await p2hInfo(t.sessionId, t.unitId)
  if (done) return replay()
  // jawaban harus pas dengan template kelas unit ini (null = alat diam tanpa formulir: cuma HM awal)
  const template = await p2hTemplateForUnit(db(), t.unitId)
  const gaps = p2hAnswerGaps(template?.items.map((i) => i.key) ?? [], items)
  if (gaps.unknown.length > 0 || gaps.missing.length > 0) {
    throw Errors.badRequest(
      tr('Isian P2H tidak cocok dengan formulir unit ini. Muat ulang tablet lalu isi lagi.'),
    )
  }
  // poin X kode stop = unit tidak boleh jalan; kode lain = boleh jalan, dicatat untuk diperbaiki sesuai tenggat
  const findings = p2hFindings(template?.items ?? [], items, template?.dangerCodes ?? {})
  const failed = findings.stop
  // HM sistem (meeting 11 Des): HM terakhir unit atau telemetri, mana yang lebih besar. Jadi isian awal kolom HM;
  // operator boleh mengganti kalau HM meter berbeda (Abel 16 Des), tapi tidak boleh di bawah HM terakhir unit
  const system = systemHm(prevHm, (await live(t.unitId))?.hm)
  if (typedHm !== undefined && prevHm != null && typedHm < prevHm) {
    throw Errors.badRequest(
      tr(
        'HM awal {0} lebih kecil dari HM terakhir unit ini ({1}). Cek lagi angka di HM meter.',
        fmtHmInput(typedHm),
        fmtHmInput(prevHm),
      ),
    )
  }
  const hm = typedHm ?? system
  // alasan cuma disimpan untuk poin X. Label dan kode poin X ikut disimpan (snapshot) supaya riwayat tetap
  // terbaca walau template berubah; sesi lama tanpa `templateId` dibaca pakai label lib/p2h.ts.
  const byKey = new Map(template?.items.map((i) => [i.key, i]))
  const now = await siteNow()
  const saved = await saveP2h(
    t.sessionId,
    {
      templateId: template?.id ?? null,
      docNo: template?.docNo ?? null,
      revision: template?.revision ?? null,
      items,
      reasons: Object.fromEntries(crossed.map((k) => [k, reasons[k]])),
      findings: Object.fromEntries(
        crossed.map((k) => {
          const code = byKey.get(k)?.dangerCode ?? ''
          const info = template?.dangerCodes[code]
          return [
            k,
            {
              label: byKey.get(k)?.label ?? k,
              code,
              action: info?.action ?? 'stop',
              due: info?.label ?? null,
            },
          ]
        }),
      ),
      hm,
      hmSource: hmSourceOf(typedHm, system),
      note: note ?? null,
      at: now.toISOString(),
      failed,
      warnings: findings.warn,
    },
    hm,
    template && {
      status: failed.length === 0 ? 'pending' : 'failed',
      at: now,
      form: {
        title: template.title,
        docNo: template.docNo,
        revision: template.revision,
        items: template.items.map((i) => ({
          key: i.key,
          section: i.sectionTitle ?? i.sectionCode,
          label: i.label,
          ok: items[i.key] ?? null,
          reason: items[i.key] === false ? (reasons[i.key] ?? null) : null,
          code: i.dangerCode,
          action: p2hAction(template.dangerCodes, i.dangerCode),
        })),
        hm,
        note: note ?? null,
      },
    },
  )
  // request lain di sesi yang sama menang duluan: efek sampingnya sudah jalan di sana
  if (!saved) return replay()
  // HM awal operator ini juga jadi HM akhir sesi sebelumnya di unit ini kalau sesi itu lupa ditutup
  const filledId =
    hm === null ? null : await fillMissingHmEnd(db(), { unitId: t.unitId, currentSessionId: t.sessionId, hm })
  if (filledId !== null) {
    await publishOps({
      type: 'session_hm_filled',
      ts: (await siteNow()).toISOString(),
      actor: t.operatorId,
      unitId: t.unitId,
      sessionId: filledId,
    })
  }
  if (failed.length === 0) {
    if (template) {
      // unit tetap Standby S04 dari login sampai control room menyetujui (p2h.service.ts yang memindah ke S06)
      await publishUi({ type: 'p2h_updated', data: { unitId: t.unitId } })
    } else if (!(await openBreakdownForUnit(t.unitId))) {
      await publishTabletStatus({
        unitId: t.unitId,
        actor: t.operatorId,
        at: await siteNow(),
        status: 'standby',
        reasonCode: READY_REASON,
      })
    }
    return { ok: true, failed, warnings: findings.warn, breakdownId: null }
  }
  // Ada poin X: unit tidak boleh mulai kerja. P2H tetap tersimpan, lalu unit dilaporkan breakdown lewat
  // jalur yang sama dengan tombol Lapor breakdown (status unit, alert control room, papan dispatch).
  // Breakdown yang masih terbuka dipakai ulang, rincian P2H ditambahkan ke keterangannya.
  const breakdownId = await reportFailedP2h(
    t,
    p2hBreakdownNote(failed, reasons, (k) => byKey.get(k)?.label ?? k),
  )
  return { ok: false, failed, warnings: findings.warn, breakdownId }
}

/**
 * Form bugar selamat, sekali per sesi setelah P2H. Jawaban berisiko tidak mengunci tablet (keputusan sementara
 * D-1 (a), lihat questions.md): operator tetap bisa Mulai kerja, control room dapat alert peringatan
 * "DT-103: operator belum fit (...)" dan pengawas yang memutuskan.
 */
export async function fitCheck(t: TabletSession, answers: FitAnswers) {
  if (!(await p2hInfo(t.sessionId, t.unitId)).done) {
    throw new AppError(409, 'P2H_REQUIRED', tr('Kirim P2H dulu sebelum form bugar selamat.'))
  }
  const at = await siteNow()
  const risks = fitRisks(answers)
  const saved = await saveFitCheck({ ...t, answers, risks, at })
  if (!saved) throw new AppError(409, 'FIT_CHECK_DONE', tr('Form bugar selamat sesi ini sudah dikirim.'))
  // baru sekarang P2H-nya bisa diputuskan control room
  await publishUi({ type: 'p2h_updated', data: { unitId: t.unitId } })
  if (risks.length > 0) {
    const [op, u] = await Promise.all([operatorForLogin(t.operatorId), live(t.unitId)])
    const alert = await insertAlert(db(), {
      type: 'fit_to_work',
      severity: 'warning',
      unitId: t.unitId,
      refTable: 'operator_session',
      refId: t.sessionId,
      title: fitAlertTitle(t.unitId, risks),
      message: op?.name ?? t.operatorId,
      locationLabel: u?.loc ?? null,
      lon: u?.lon ?? null,
      lat: u?.lat ?? null,
      targetRoles: ['dispatcher', 'safety'],
      createdAt: at,
      payload: { operatorId: t.operatorId, risks },
      actor: t.operatorId,
    })
    await publishUi({ type: 'alert', data: alert }, t.unitId)
  }
  return { fit: risks.length === 0, risks }
}

/** Kategori breakdown untuk P2H tidak lolos: "Lainnya", rincian poin ada di keterangan. */
const P2H_BREAKDOWN_CATEGORY = 'B09'

/** "P2H tidak lolos (2 poin): Level oli engine (oli kurang); Fungsi steering (berat)". Cuma poin kode stop. */
async function reportFailedP2h(t: TabletSession, note: string): Promise<number> {
  const report = () =>
    breakdowns.ensureForUnit(
      { unitId: t.unitId, categoryCode: P2H_BREAKDOWN_CATEGORY, note },
      t.operatorId,
      'tablet',
      t.operatorId,
    )
  // ketuk dua kali: request lain membuat breakdown yang sama lebih dulu, pakai yang itu
  return report().catch((e) => {
    if (e instanceof AppError && e.status === 409) return report()
    throw e
  })
}

function p2hBreakdownNote(
  failed: string[],
  reasons: Partial<Record<string, string>>,
  label: (key: string) => string,
): string {
  const parts = failed.map((k) => `${label(k)} (${reasons[k] ?? ''})`)
  return `P2H tidak lolos (${failed.length} poin): ${parts.join('; ')}`.slice(0, 1000)
}

/** `queuedAt` = kiriman tertunda (`/api/tablet/sync`): jam operator menekan tombol, sudah dibatasi server. */
export async function setStatus(
  t: TabletSession,
  status: UnitStatus,
  reasonCode: string | null,
  queuedAt?: Date,
) {
  if (reasonCode) {
    const cat = await reasonCategory(reasonCode)
    if (!cat) throw Errors.badRequest(tr('Alasan tidak dikenal.'))
    if (cat !== status && !(status === 'maintenance' && cat === 'maintenance')) {
      throw Errors.badRequest(tr('Alasan tidak cocok dengan status yang dipilih.'))
    }
  } else if (status === 'standby' || status === 'delay') {
    throw Errors.badRequest(tr('Pilih alasan standby atau delay dulu.'))
  }
  if (await openBreakdownForUnit(t.unitId)) {
    throw Errors.conflict(
      tr('Unit masih breakdown. Status kembali ke Operasi setelah control room menyelesaikan perbaikan.'),
    )
  }
  if (status === 'operating') {
    // sudah Operasi ("Lanjut operasi" diketuk lagi): tidak ada yang berubah
    if ((await live(t.unitId))?.st === 'operating') return { status, reasonCode: null }
    // Operasi dari status apa pun sama dengan Mulai kerja (P2H, penugasan, jam terima): tidak ada jalan pintas
    return startWork(t, queuedAt)
  }
  const at = queuedAt ?? (await siteNow())
  await publishTabletStatus({
    unitId: t.unitId,
    actor: t.operatorId,
    at,
    status,
    reasonCode,
    queued: Boolean(queuedAt),
  })
  return { status, reasonCode }
}

function startWorkError(code: string, message: string): AppError {
  return new AppError(409, code, message)
}

/** Syarat P2H sebelum unit boleh Operasi dari tablet: sudah dikirim dan disetujui control room. */
export async function requireP2h(t: Pick<TabletSession, 'sessionId' | 'unitId'>): Promise<void> {
  const { done, blocked } = await p2hInfo(t.sessionId, t.unitId)
  if (!done) throw startWorkError('P2H_REQUIRED', tr('Kirim P2H dulu sebelum mulai kerja.'))
  if (blocked === 'failed')
    throw startWorkError('P2H_FAILED', tr('P2H tidak lolos. Lapor breakdown dulu, unit tidak boleh jalan.'))
  if (blocked)
    throw startWorkError('P2H_WAITING', tr('P2H belum disetujui control room. Tunggu approval dulu.'))
}

/**
 * Mulai kerja dari kartu Arahan penugasan: P2H sudah disetujui, tidak ada breakdown terbuka, unit belum Operasi, dan
 * ada penugasan. Jam terima penugasan dicatat (idempoten per sesi), lalu status Operasi. Kiriman tertunda
 * (`queuedAt`, "Lanjut operasi") tidak mencatat jam terima: penugasannya bisa berganti saat tablet tanpa sinyal.
 */
export async function startWork(
  t: TabletSession,
  queuedAt?: Date,
): Promise<{ status: 'operating'; reasonCode: null; acknowledgedAt: string | null }> {
  await requireP2h(t)
  if (await openBreakdownForUnit(t.unitId)) {
    throw startWorkError(
      'UNIT_BREAKDOWN',
      tr('Unit masih breakdown. Mulai kerja setelah control room menyelesaikan perbaikan.'),
    )
  }
  if ((await live(t.unitId))?.st === 'operating') {
    throw startWorkError('ALREADY_OPERATING', tr('Unit sudah Operasi.'))
  }
  if ((await assignmentFor(db(), t.unitId)).kind === 'none') {
    throw startWorkError('NO_ASSIGNMENT', tr('Belum ada penugasan. Tunggu dispatcher.'))
  }
  const at = queuedAt ?? (await siteNow())
  const ack = queuedAt ? null : await recordAssignmentAck({ ...t, at })
  await publishTabletStatus({
    unitId: t.unitId,
    actor: t.operatorId,
    at,
    status: 'operating',
    reasonCode: null,
    queued: Boolean(queuedAt),
  })
  return { status: 'operating', reasonCode: null, acknowledgedAt: ack?.toISOString() ?? null }
}

export async function reportBreakdown(
  t: TabletSession,
  categoryCode: string,
  note?: string,
  queuedAt?: Date,
) {
  if (categoryCode === P2H_BREAKDOWN_CATEGORY && (note ?? '').length < 3) {
    throw new AppError(
      400,
      'NOTE_REQUIRED',
      tr('Tulis kerusakannya dulu untuk breakdown Lainnya, minimal 3 huruf.'),
    )
  }
  return breakdowns.create(
    { unitId: t.unitId, categoryCode, note },
    t.operatorId,
    'tablet',
    t.operatorId,
    queuedAt,
  )
}

export async function sendMessage(
  t: TabletSession,
  body: string,
  quickCode: string | null,
  clientId?: string,
) {
  const u = await live(t.unitId)
  const site = (await import('@fms/shared/config')).loadSiteConfig()
  if (!quickCode && u && u.spd > site.rules.chat.block_free_text_over_kmh) {
    throw Errors.conflict(tr('Ketik pesan saat unit berhenti. Saat jalan pakai tombol pesan cepat.'))
  }
  return chat.sendFromOperator(t.unitId, t.operatorId, { body, quickCode, clientId })
}

export async function readMessages(t: TabletSession) {
  return chat.read(`unit:${t.unitId}`, 'operator')
}

/** Langkah pemandu arah rute tersimpan. Graf gagal dimuat atau ruas sudah hilang: `[]` (tablet tanpa kartu arahan). */
async function stepsFor(edges: EdgeRef[] | null, fromNode: string | null): Promise<RouteStep[]> {
  if (!edges?.length || !fromNode) return []
  try {
    return routeManeuvers(await roadGraph(), edges, fromNode)
  } catch {
    return []
  }
}

/** Semua yang dibutuhkan layar tablet dalam satu panggilan. */
export async function state(t: TabletSession) {
  const now = await siteNow()
  const shift = shiftAt(now)
  const { openOrdersForUnit } = await import('../dispatch/dispatch.repository')
  const [
    ctx,
    u,
    codes,
    messages,
    broadcastAll,
    openBd,
    orders,
    orderRoute,
    p2hState,
    sess,
    kind,
    assignment,
  ] = await Promise.all([
    tabletContext(t.unitId, t.operatorId),
    live(t.unitId),
    // urutan "paling sering dipakai": unit ini, 7 hari terakhir (keputusan 11 Nov)
    delayCodesForTablet(t.unitId, new Date(now.getTime() - 7 * 86_400_000), now),
    listMessages(`unit:${t.unitId}`, 50),
    listMessages('broadcast:all', 5),
    openBreakdownForUnit(t.unitId),
    openOrdersForUnit(t.unitId),
    activeOrderRoute(t.unitId, now),
    p2hInfo(t.sessionId, t.unitId),
    sessionInfo(t.sessionId),
    unitKind(db(), t.unitId),
    assignmentFor(db(), t.unitId),
  ])
  const shown = tabletShift(sess, now)
  const shownKey = { shiftDate: shown.shiftDate, shiftCode: shown.code }
  const ritase = await tabletRitase(db(), { operatorId: t.operatorId, unitId: t.unitId, ...shownKey })
  const sessionShiftEnd = sess ? shiftByDate(sess.shiftDate, sess.shiftCode).end : shift.end
  let fleet = null
  if (ctx.fleet) {
    const { haulEdges, haulFrom, retEdges, retFrom, overrideDumpName, overrideDumpNode, ...f } = ctx.fleet
    fleet = {
      ...f,
      haulSteps: await stepsFor(haulEdges, haulFrom),
      retSteps: await stepsFor(retEdges, retFrom),
    }
    // titik buang khusus (Assign): garis angkut/kembali dan pemandu arah lewat jalan terpendek ke area itu
    if (overrideDumpNode && haulFrom) {
      const g = await roadGraph().catch(() => null)
      const haul = g ? routeBetween(g, haulFrom, overrideDumpNode) : null
      const ret = g ? routeBetween(g, overrideDumpNode, haulFrom) : null
      if (haul && ret)
        fleet = {
          ...fleet,
          dumpName: overrideDumpName,
          haul: { type: 'LineString', coordinates: haul.coordinates },
          ret: { type: 'LineString', coordinates: ret.coordinates },
          haulSteps: await stepsFor(haul.edges, haulFrom),
          retSteps: await stepsFor(ret.edges, overrideDumpNode),
        }
    }
  }
  let order = null
  if (orderRoute) {
    const { edges, fromNode, ...o } = orderRoute
    order = { ...o, steps: await stepsFor(edges, fromNode) }
  }
  const fleetBroadcast = ctx.fleet ? await listMessages(`broadcast:${ctx.fleet.id}`, 5) : []
  const quick = await quickMessagesByKind()
  const cats = masterFiles.breakdownCategories().map((c) => ({ code: c.code, name: c.name, icon: c.icon }))
  const site = (await import('@fms/shared/config')).loadSiteConfig()
  return {
    now: now.toISOString(),
    shift: {
      code: shift.code,
      name: shift.name,
      date: shift.shiftDate,
      theme: site.shifts.find((s) => s.code === shift.code)?.tablet_theme ?? 'dark',
      /** jam selesai shift milik sesi ini (bukan shift sekarang): dasar pengingat dan tombol Shift selesai */
      endsAt: sessionShiftEnd.toISOString(),
      /** zona waktu profil site (IANA) + labelnya: tablet Android memformat semua jam di zona ini */
      timeZone: siteTimeZone(),
      tzLabel: tzLabel(),
    },
    session: {
      id: t.sessionId,
      loginAt: (sess?.loginAt ?? now).toISOString(),
      hmStart: sess?.hmLogin ?? null,
      unitKind: kind,
      /** unit pernah Operasi sejak login sesi ini: keluar wajib lewat Shift selesai, tombol jadi Lanjut kerja */
      workStarted: sess?.workStarted ?? false,
    },
    unit: ctx.unit,
    operator: ctx.operator && {
      ...ctx.operator,
      /** kunci cache `?v=` untuk GET /api/tablet/photo, null = belum ada foto */
      photoUpdatedAt: ctx.operator.photoUpdatedAt?.toISOString() ?? null,
    },
    fleet,
    live: u,
    /** ritase operator ini di shift yang tampil; `live.rit` tetap ritase unit untuk dashboard */
    ritase: ritase.operatorShift,
    /** ritase sehari produksi (klien 24 Des). `resetAt` = jam shift ini selesai, tablet ambil ulang state saat itu */
    ritaseToday: { ...ritase, ...shownKey, resetAt: shown.end.toISOString() },
    delayCodes: codes,
    quickMessages: quick.operator_to_dispatcher ?? [],
    breakdownCategories: cats,
    messages,
    broadcasts: [...broadcastAll, ...fleetBroadcast]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-5),
    breakdown: openBd ? await getBreakdown(openBd) : null,
    rules: { chatBlockOverKmh: site.rules.chat.block_free_text_over_kmh },
    orders,
    orderRoute: order,
    /** isi kartu Arahan penugasan */
    assignment,
    /**
     * belum P2H: tablet balik ke layar P2H. `lastHm` = HM sistem (sama dengan p2h()), isian awal
     * kolom HM awal; `prevHm` = batas bawah ketikan operator. `template` = formulir
     * kelas unit ini (null = alat diam tanpa formulir), cuma dikirim selama P2H belum diisi.
     */
    p2h: {
      done: p2hState.done,
      lastHm: systemHm(p2hState.prevHm, u?.hm),
      prevHm: p2hState.prevHm ?? null,
      template: p2hState.done ? null : await p2hTemplateForUnit(db(), t.unitId),
      /** kiriman terakhir sesi ini: menunggu, disetujui (QR di /api/tablet/p2h/qr), atau ditolak + alasannya */
      approval: p2hState.approval,
    },
    /** P2H sudah tapi form bugar selamat belum: tablet balik ke form itu */
    fitCheck: { done: await fitCheckDone(t.sessionId) },
    // nama tampilan per fleet untuk teks perintah ("Pindah ke ..."); dulu kode excavator, sekarang nama fleet
    loaders: Object.fromEntries(
      (await import('../dispatch/dispatch.repository').then((m) => m.fleets())).map((f) => [f.id, f.name]),
    ),
  }
}
