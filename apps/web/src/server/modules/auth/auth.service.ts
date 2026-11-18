import 'server-only'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import { AppError } from '../../http'
import { logger } from '../../logger'
import { readyRedis } from '../../redis-ready'
import { findUserById, insertAudit, type UserRow } from './auth.repository'
import type { LoginInput } from './auth.schema'

const WINDOW_S = 300
/** Batas per username+IP, dan batas per username saja (tidak bisa diakali dengan ganti IP). */
const MAX_PER_IP = 8
const MAX_PER_USER = 20

/** Batasi percobaan login. Kalau Redis bermasalah, login tetap jalan (dicatat). */
async function checkRateLimit(key: string, max: number): Promise<void> {
  const r = readyRedis()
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
    await readyRedis()?.del(key)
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

export async function login(
  input: LoginInput,
  ip: string,
): Promise<Pick<UserRow, 'id' | 'fullName' | 'role'>> {
  const username = input.username.toLowerCase()
  const rlKey = `rl:login:${username}:${ip}`
  const rlUserKey = `rl:login:${username}`
  await checkRateLimit(rlUserKey, MAX_PER_USER)
  await checkRateLimit(rlKey, MAX_PER_IP)

  const user = await findUserById(username)
  const valid = await bcrypt.compare(input.password, user?.passwordHash ?? getDummyHash())
  if (!user || !valid || !user.isActive) {
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      tr('Username atau password salah. Cek lagi lalu coba masuk.'),
    )
  }
  await clearRateLimit(rlKey)
  await clearRateLimit(rlUserKey)
  await insertAudit(user.id, 'login', { ip })
  return { id: user.id, fullName: user.fullName, role: user.role }
}

export async function recordLogout(userId: string) {
  await insertAudit(userId, 'logout', {})
}
