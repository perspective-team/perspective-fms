import 'server-only'
import { randomBytes } from 'node:crypto'
import {
  type Db,
  findAccount,
  insertCoreAudit,
  listGrants,
  listSites,
  loadRoles,
  type SiteRow,
} from '@fms/db'
import { type UserAction, type UserActor, userDenial } from '@fms/domain'
import {
  GLOBAL_ROLES,
  type GlobalRole,
  ROLE_RANK,
  type RoleId,
  type UserAdminRow,
  type UserDenial,
  type UsersData,
} from '@fms/shared'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import { denialText } from '@/lib/user-text'
import { core } from '../../core-db'
import type { Tx } from '../../db'
import { AppError, Errors } from '../../http'
import * as repo from './users.repository'
import type { CreateUserInput, GrantInput } from './users.schema'

type WithPassword = { user: UserAdminRow; temporaryPassword: string }

function denialError(code: UserDenial): AppError {
  const message = denialText(code)
  if (code === 'not_visible') return new AppError(404, 'NOT_FOUND', message)
  if (['self', 'other_site', 'target_demo', 'password_pending'].includes(code))
    return Errors.conflict(message)
  return new AppError(403, 'FORBIDDEN', message)
}

async function readActor(sql: Db | Tx, id: string): Promise<UserActor> {
  const account = await findAccount(sql as Db, id)
  if (!account?.isActive) throw Errors.unauthorized()
  if (account.mustChangePassword) throw Errors.passwordChangeRequired()
  const grants = account.globalRole ? [] : await listGrants(sql as Db, id)
  return {
    id,
    globalRole: account.globalRole,
    isDemo: account.isDemo,
    adminSites: grants.filter((g) => g.isActive && g.roleId === 'admin').map((g) => g.siteId),
  }
}

/**
 * Pembungkus semua tulis. Selalu tersisa satu developer aktif tanpa dihitung: cuma developer aktif yang bisa mengubah
 * developer, tidak bisa mengubah diri sendiri, dan statusnya dibaca sesudah kunci.
 */
function asActor<T>(actorId: string, fn: (tx: Tx, actor: UserActor) => Promise<T>): Promise<T> {
  return core().begin(async (tx) => {
    await repo.lockAccounts(tx)
    return fn(tx, await readActor(tx, actorId))
  }) as Promise<T>
}

/** Site aktif yang dikelola pelaku. */
async function managedSites(sql: Db | Tx, actor: UserActor): Promise<SiteRow[]> {
  const all = await listSites(sql as Db)
  return all.filter((s) => s.isActive && (actor.globalRole || actor.adminSites.includes(s.id)))
}

/** Baris untuk pelaku ini: site di luar kelolaannya cuma jadi `otherSites`. */
function toRow(actor: UserActor, sites: SiteRow[], a: repo.AccountGrants): UserAdminRow {
  const grants = a.grants.filter((g) => sites.some((s) => s.id === g.siteId))
  const denied: UserAdminRow['denied'] = {}
  const actions: Exclude<UserAction, { kind: 'create' }>[] = [
    // mengubah akses yang ada; menambah site dinilai saat dikirim
    { kind: 'grant', siteId: sites[0]?.id ?? '', isActive: false },
    { kind: 'status' },
    { kind: 'reset' },
    { kind: 'global_role', value: null },
  ]
  for (const action of actions) {
    const code = userDenial(actor, a, action)
    if (code) denied[action.kind] = code
  }
  return { ...a, grants, otherSites: grants.length < a.grants.length, denied }
}

async function readRow(tx: Tx, actor: UserActor, id: string): Promise<UserAdminRow> {
  const [account] = await repo.listAccounts(tx, { id })
  if (!account) throw denialError('not_visible')
  return toRow(actor, await managedSites(tx, actor), account)
}

export async function list(actorId: string): Promise<UsersData> {
  const sql = core()
  const actor = await readActor(sql, actorId)
  // akun demo boleh melihat, jadi bukan `userDenial`
  if (!actor.globalRole && actor.adminSites.length === 0) throw denialError('not_admin')
  const [sites, roles, accounts] = await Promise.all([
    managedSites(sql, actor),
    loadRoles(sql),
    repo.listAccounts(sql, actor.globalRole ? {} : { siteIds: actor.adminSites }),
  ])
  return {
    me: { id: actor.id, globalRole: actor.globalRole, canEdit: !actor.isDemo },
    sites: sites.map(({ id, name }) => ({ id, name })),
    roles: roles
      .filter((r) => !(GLOBAL_ROLES as readonly string[]).includes(r.id))
      // stabil: role buatan sendiri tepat di bawah role dasarnya
      .sort((a, b) => ROLE_RANK.indexOf(a.baseRole) - ROLE_RANK.indexOf(b.baseRole))
      .map(({ id, name }) => ({ id, name })),
    users: accounts.map((a) => toRow(actor, sites, a)),
  }
}

/** Site harus ada dan aktif, role harus role per site. */
async function checkGrants(
  tx: Tx,
  actor: UserActor,
  grants: readonly { siteId: string; roleId: RoleId }[],
): Promise<void> {
  const sites = await managedSites(tx, actor)
  if (!grants.every((g) => sites.some((s) => s.id === g.siteId))) throw denialError('not_visible')
  const roles = await repo.lockSiteRoles(
    tx,
    grants.map((g) => g.roleId),
  )
  if (!grants.every((g) => roles.includes(g.roleId)))
    throw Errors.badRequest(
      tr('Role yang dipilih tidak bisa diberikan. Muat ulang halaman lalu pilih role lain.'),
    )
}

function audit(
  tx: Tx,
  actor: UserActor,
  action: `user_${string}`,
  id: string,
  data: Record<string, unknown>,
  siteId: string | null = null,
): Promise<void> {
  return insertCoreAudit(tx, { siteId, actor: actor.id, action, entity: 'account', entityId: id, data })
}

/** Ubah satu akun yang sudah ada: baca target, cek aturan, `write`, lalu balas barisnya yang baru. */
function change(
  actorId: string,
  id: string,
  action: UserAction,
  write: (tx: Tx, actor: UserActor, target: repo.AccountGrants) => Promise<void>,
): Promise<UserAdminRow> {
  return asActor(actorId, async (tx, actor) => {
    const target = await repo.lockAccount(tx, id)
    const code = userDenial(actor, target, action)
    if (code || !target) throw denialError(code ?? 'not_visible')
    await write(tx, actor, target)
    return readRow(tx, actor, id)
  })
}

/**
 * Password sementara, cuma pernah ada di balasan. Hash dibuat sebelum transaksi: lambat, dan kuncinya dipakai semua orang.
 * Yang jelas tidak boleh ditolak dulu, aturan lengkapnya tetap dicek di dalam kunci.
 */
async function temporaryPassword(actorId: string): Promise<{ password: string; hash: string }> {
  const actor = await readActor(core(), actorId)
  const code = userDenial(actor, null, { kind: 'create', siteIds: [], globalRole: null })
  if (code) throw denialError(code)
  const password = randomBytes(9).toString('base64url')
  return { password, hash: await bcrypt.hash(password, 10) }
}

export async function create(actorId: string, input: CreateUserInput): Promise<WithPassword> {
  const { username: id, fullName, title, globalRole, grants } = input
  const { password, hash } = await temporaryPassword(actorId)
  const user = await asActor(actorId, async (tx, actor) => {
    const code = userDenial(actor, null, { kind: 'create', siteIds: grants.map((g) => g.siteId), globalRole })
    if (code) throw denialError(code)
    await checkGrants(tx, actor, grants)
    if (!(await repo.insertAccount(tx, { id, fullName, title, globalRole, hash })))
      throw new AppError(409, 'USERNAME_TAKEN', tr('Username {0} sudah dipakai. Pilih username lain.', id))
    for (const g of grants) await repo.saveGrant(tx, id, { ...g, isActive: true })
    await audit(tx, actor, 'user_create', id, { fullName, title, globalRole, grants })
    return readRow(tx, actor, id)
  })
  return { user, temporaryPassword: password }
}

export function setGrant(
  actorId: string,
  id: string,
  siteId: string,
  input: GrantInput,
): Promise<UserAdminRow> {
  const action = { kind: 'grant', siteId, isActive: input.isActive } as const
  return change(actorId, id, action, async (tx, actor, target) => {
    const old = target.grants.find((g) => g.siteId === siteId)
    // dari baris yang terkunci, bukan dari layar pengirim: admin lain bisa baru saja mengubahnya
    const { roleId = old?.roleId, isActive = old?.isActive ?? true } = input
    if (!roleId) throw Errors.badRequest(tr('Pilih role untuk site ini dulu.'))
    await checkGrants(tx, actor, [{ siteId, roleId }])
    if (old?.roleId === roleId && old.isActive === isActive) return
    await repo.saveGrant(tx, id, { siteId, roleId, isActive })
    const from = old ? { roleId: old.roleId, isActive: old.isActive } : null
    await audit(tx, actor, 'user_access', id, { from, to: { roleId, isActive } }, siteId)
  })
}

export function setStatus(actorId: string, id: string, isActive: boolean): Promise<UserAdminRow> {
  return change(actorId, id, { kind: 'status' }, async (tx, actor, target) => {
    if (target.isActive === isActive) return
    await repo.setActive(tx, id, isActive)
    await audit(tx, actor, 'user_status', id, { from: target.isActive, to: isActive })
  })
}

export function setGlobalRole(actorId: string, id: string, value: GlobalRole | null): Promise<UserAdminRow> {
  return change(actorId, id, { kind: 'global_role', value }, async (tx, actor, target) => {
    // tanpa ini, mencabut role yang memang tidak ada ikut menutup semua akses site-nya
    if (target.globalRole === value) return
    await repo.setGlobalRole(tx, id, value)
    if (!value) await repo.closeAllSites(tx, id)
    await audit(tx, actor, 'user_global_role', id, { from: target.globalRole, to: value })
  })
}

/** Semua sesi akun itu langsung mati: cookie memuat tanda hash password lama. */
export async function resetPassword(actorId: string, id: string): Promise<WithPassword> {
  const { password, hash } = await temporaryPassword(actorId)
  const user = await change(actorId, id, { kind: 'reset' }, async (tx, actor) => {
    await repo.setTemporaryPassword(tx, id, hash)
    await audit(tx, actor, 'user_password_reset', id, {})
  })
  return { user, temporaryPassword: password }
}
