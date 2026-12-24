import 'server-only'
import { findAccount, insertCoreAudit } from '@fms/db'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import { core } from '../../core-db'
import { AppError } from '../../http'
import { logger } from '../../logger'
import { coreRedis } from '../../redis'
import { readyRedis } from '../../redis-ready'
import { findUserById, type UserRow } from './auth.repository'
import type { LoginInput } from './auth.schema'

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

// Hash dummy supaya waktu respon sama saat user tidak ada (hindari user enumeration).
let dummyHash: string | null = null
function getDummyHash(): string {
  dummyHash ??= bcrypt.hashSync('tidak-dipakai', 10)
  return dummyHash
}

/** Alasan login gagal di log aktivitas. Pesan ke pengguna tetap sama (hindari user enumeration). */
export type LoginFailReason = 'unknown_user' | 'wrong_password' | 'inactive' | 'rate_limited'

/** Akun berlaku untuk semua site, jadi masuk dan keluar dicatat di core tanpa site. */
function insertAudit(actor: string | null, action: string, data: Record<string, unknown>) {
  return insertCoreAudit(core(), {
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

export async function login(
  input: LoginInput,
  ip: string,
  ua = '',
): Promise<Pick<UserRow, 'id' | 'fullName' | 'role'>> {
  const username = input.username.toLowerCase()
  const rlKey = `rl:login:${username}:${ip}`
  const rlUserKey = `rl:login:${username}`
  const meta = { ip, ua: ua.slice(0, 300) }
  // actor cuma diisi kalau username memang ada; username asing disimpan di data (dipotong, bisa saja salah ketik)
  const fail = (actor: string | null, reason: LoginFailReason) =>
    auditSafe(actor, 'login_failed', { ...meta, username: username.slice(0, 64), reason })
  try {
    await checkRateLimit(rlUserKey, MAX_PER_USER)
    await checkRateLimit(rlKey, MAX_PER_IP)
  } catch (err) {
    await fail(null, 'rate_limited')
    throw err
  }

  const account = await findAccount(core(), username)
  const valid = await bcrypt.compare(input.password, account?.passwordHash ?? getDummyHash())
  // null = tidak punya akses ke site ini. Selalu dicari, supaya waktu respon tidak membedakan password benar
  const user = await findUserById(username)
  if (!account || !valid || !user?.isActive) {
    await fail(account?.id ?? null, !account ? 'unknown_user' : !valid ? 'wrong_password' : 'inactive')
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      tr('Username atau password salah. Cek lagi lalu coba masuk.'),
    )
  }
  await clearRateLimit(rlKey)
  await clearRateLimit(rlUserKey)
  await insertAudit(user.id, 'login', meta)
  return { id: user.id, fullName: user.fullName, role: user.role }
}

export async function recordLogout(userId: string, ip: string, ua = '') {
  await auditSafe(userId, 'logout', { ip, ua: ua.slice(0, 300) })
}
