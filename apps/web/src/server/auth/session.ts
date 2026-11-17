import 'server-only'
import type { Role } from '@fms/shared'
import { getIronSession, type SessionOptions } from 'iron-session'
import { cookies } from 'next/headers'
import { env } from '../env'
import { Errors } from '../http'
import { findUserById } from '../modules/auth/auth.repository'

export type ControlSession = { userId: string; role: Role; name: string }
export type TabletSession = { unitId: string; operatorId: string; sessionId: number }

export const CONTROL_COOKIE = 'fms_session'
export const TABLET_COOKIE = 'fms_tablet'

/** 12 jam + jeda, cukup untuk satu shift. */
const TTL_S = 13 * 60 * 60

export function controlSessionOptions(): SessionOptions {
  const e = env()
  return {
    cookieName: CONTROL_COOKIE,
    password: e.SESSION_SECRET,
    ttl: TTL_S,
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: e.COOKIE_SECURE, path: '/' },
  }
}

export function tabletSessionOptions(): SessionOptions {
  const e = env()
  return {
    cookieName: TABLET_COOKIE,
    password: e.SESSION_SECRET,
    ttl: TTL_S,
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: e.COOKIE_SECURE, path: '/' },
  }
}

export async function controlSession() {
  return getIronSession<Partial<ControlSession>>(await cookies(), controlSessionOptions())
}

export async function tabletSession() {
  return getIronSession<Partial<TabletSession>>(await cookies(), tabletSessionOptions())
}

/** Sesi control room yang valid, atau null. Role dan status aktif selalu dari DB, cookie cuma dipercaya untuk userId. */
export async function currentUser(): Promise<ControlSession | null> {
  const s = await controlSession()
  if (!s.userId) return null
  const u = await findUserById(s.userId)
  return u?.isActive ? { userId: u.id, role: u.role, name: u.fullName } : null
}

/** Wajib login (untuk controller API). */
export async function requireUser(): Promise<ControlSession> {
  const u = await currentUser()
  if (!u) throw Errors.unauthorized()
  return u
}
