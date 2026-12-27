import 'server-only'
import { type AccountRow, type Db, type DbTx, findAccount, insertCoreAudit, quickLoginEnabled } from '@fms/db'
import { passwordProblem } from '@fms/domain'
import { KEYS } from '@fms/shared'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import { core } from '../../core-db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { coreRedis } from '../../redis'
import { readyRedis } from '../../redis-ready'
import { passwordStamp } from '../../sites'
import * as repo from './auth.repository'
import type { LoginInput, PasswordInput } from './auth.schema'

const WINDOW_S = 300
/** Batas per username+IP, dan batas per username saja (tidak bisa diakali dengan ganti IP). */
const MAX_PER_IP = 8
const MAX_PER_USER = 20

/** Batasi percobaan login, dihitung satu untuk semua site (akunnya sama). Kalau Redis bermasalah, login tetap jalan (dicatat). */
async function checkRateLimit(key: string, max: number): Promise<void> {
  const r = readyRedis(coreRedis())
  if (!r) {
    logger.warn('rate limit login dilewati: redis tidak siap')
    return
  }
  try {
    const n = await r.incr(key)
    if (n === 1) await r.expire(key, WINDOW_S)
    if (n > max) {
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        tr('Terlalu banyak percobaan masuk. Tunggu 5 menit lalu coba lagi.'),
      )
    }
  } catch (err) {
    if (err instanceof AppError) throw err
    logger.warn({ err }, 'rate limit login dilewati: redis tidak tersedia')
  }
}

async function clearRateLimit(key: string) {
  try {
    await readyRedis(coreRedis())?.del(key)
  } catch {
    // tidak kritis
  }
}

type Client = { ip: string; ua: string }
type Fail = (actor: string | null, reason: LoginFailReason) => Promise<void>

/** Pembatas dan catatan gagal untuk tiap tempat password akun ini ditebak: login dan ganti password. */
async function startAttempt(username: string, meta: Client): Promise<{ fail: Fail; clear(): Promise<void> }> {
  const rlUserKey = KEYS.loginAttempts(username)
  const rlKey = KEYS.loginAttemptsIp(username, meta.ip)
  // actor cuma diisi kalau username memang ada; username asing disimpan di data (dipotong, bisa saja salah ketik)
  const fail: Fail = (actor, reason) =>
    auditSafe(actor, 'login_failed', { ...meta, username: username.slice(0, 64), reason })
  try {
    await checkRateLimit(rlUserKey, MAX_PER_USER)
    await checkRateLimit(rlKey, MAX_PER_IP)
  } catch (err) {
    await fail(null, 'rate_limited')
    throw err
  }
  return {
    fail,
    clear: async () => {
      await clearRateLimit(rlKey)
      await clearRateLimit(rlUserKey)
    },
  }
}

// Hash dummy supaya waktu respon sama saat user tidak ada (hindari user enumeration).
let dummyHash: string | null = null
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync('tidak-dipakai', 10)
  return dummyHash
}

/** Alasan login gagal di log aktivitas. Pesan ke pengguna tetap sama (hindari user enumeration). */
export type LoginFailReason =
  | 'unknown_user'
  | 'wrong_password'
  | 'inactive'
  | 'quick_login_off'
  | 'rate_limited'

/** Akun berlaku untuk semua site, jadi masuk dan keluar dicatat di core tanpa site. */
function insertAudit(
  actor: string | null,
  action: string,
  data: Record<string, unknown>,
  sql: Db | DbTx = core(),
) {
  return insertCoreAudit(sql, {
    siteId: null,
    actor,
    action,
    entity: 'app_user',
    entityId: actor ?? undefined,
    data,
  })
}

/** Log aktivitas tidak boleh menggagalkan login: kalau DB gagal menulis, cukup dicatat di log server. */
async function auditSafe(actor: string | null, action: string, data: Record<string, unknown>) {
  try {
    await insertAudit(actor, action, data)
  } catch (err) {
    logger.warn({ err, action }, 'gagal mencatat log aktivitas')
  }
}

/** Cocokkan password dan status akun, `pw` untuk isi cookie. Site yang boleh dibuka tidak dilihat di sini (`accountSites`). */
export async function login(
  input: LoginInput,
  ip: string,
  ua = '',
): Promise<Pick<AccountRow, 'id' | 'fullName'> & { pw: string }> {
  const username = input.username.toLowerCase()
  const meta = { ip, ua: ua.slice(0, 300) }
  const attempt = await startAttempt(username, meta)

  const account = await findAccount(core(), username)
  const valid = await bcrypt.compare(input.password, account?.passwordHash ?? getDummyHash())
  const refused: LoginFailReason | null = !account
    ? 'unknown_user'
    : !valid
      ? 'wrong_password'
      : !account.isActive
        ? 'inactive'
        : account.isDemo && !(await quickLoginEnabled(core()))
          ? 'quick_login_off'
          : null
  if (!account || refused) {
    await attempt.fail(account?.id ?? null, refused ?? 'unknown_user')
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      tr('Username atau password salah. Cek lagi lalu coba masuk.'),
    )
  }
  await attempt.clear()
  await insertAudit(account.id, 'login', meta)
  return { id: account.id, fullName: account.fullName, pw: passwordStamp(account.passwordHash) }
}

/**
 * Ganti password sementara, cuma selama `must_change_password`. Password sementara tetap diminta supaya sesi curian
 * tidak bisa memasang password baru. Balasan: `pw` untuk cookie baru, sesi lain dengan password lama langsung mati.
 */
export async function changePassword(id: string, input: PasswordInput, ip: string, ua = ''): Promise<string> {
  const account = await findAccount(core(), id)
  if (!account?.isActive) throw Errors.unauthorized()
  if (!account.mustChangePassword)
    throw Errors.conflict(tr('Password akun ini sudah diganti. Buka halaman utama untuk lanjut.'))
  const problem = passwordProblem(input.newPassword)
  if (problem) throw Errors.badRequest(tr('Password baru {0}.', tr(problem)))
  if (input.newPassword === input.currentPassword)
    throw Errors.badRequest(tr('Password baru harus beda dari password sementara.'))

  const meta = { ip, ua: ua.slice(0, 300) }
  const attempt = await startAttempt(id, meta)
  if (!(await bcrypt.compare(input.currentPassword, account.passwordHash))) {
    await attempt.fail(id, 'wrong_password')
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      tr('Password sementara salah. Cek lagi, atau minta admin mereset password.'),
    )
  }
  const newHash = await bcrypt.hash(input.newPassword, 10)
  await core().begin(async (tx) => {
    if (!(await repo.replacePassword(tx, { id, oldHash: account.passwordHash, newHash })))
      throw Errors.conflict(
        tr('Password akun ini baru saja direset. Keluar, lalu masuk dengan password sementara yang baru.'),
      )
    // tanpa IP dan perangkat: baris ini tidak ikut dihapus sesudah 90 hari seperti baris login
    await insertAudit(id, 'user_password_change', {}, tx)
  })
  await attempt.clear()
  return passwordStamp(newHash)
}

export async function recordLogout(userId: string, ip: string, ua = '') {
  await auditSafe(userId, 'logout', { ip, ua: ua.slice(0, 300) })
}
