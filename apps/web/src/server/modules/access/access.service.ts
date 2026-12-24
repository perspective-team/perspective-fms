import 'server-only'
import { randomBytes } from 'node:crypto'
import { insertCoreAudit, loadAccessMap, loadRoles } from '@fms/db'
import { accessKeysOf, validateAccessSave } from '@fms/domain'
import {
  ACCESS_CATALOG,
  type AccessAction,
  type AccessData,
  type AccessHistoryItem,
  type AccessKey,
  BUILTIN_ROLES,
  KEYS,
  ROLE_NAMES,
  type RoleChange,
  type RoleEdit,
  type RoleId,
} from '@fms/shared'
import { issueText } from '@/lib/access-text'
import { tr, translate } from '@/lib/i18n'
import { PAGE_KEYS } from '@/lib/nav'
import { invalidateRoleAccess } from '../../auth/access'
import { core } from '../../core-db'
import type { Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishUiAll } from '../../ops'
import { coreRedis } from '../../redis'
import * as repo from './access.repository'
import type { CreateRoleInput, SaveAccessInput, UpdateRoleInput } from './access.schema'

const HISTORY_LIMIT = 20
/** Batas tunggu Redis setelah simpan; DB sudah tersimpan, proses lain jatuh ke muat ulang 30 detik. */
const NOTIFY_TIMEOUT_MS = 1_000

/**
 * Nama yang sudah berarti role bawaan (id dan label dua bahasa) atau operator tablet: Log aktivitas mencari
 * label dari nama role.
 */
const RESERVED_NAMES = new Set([
  'operator',
  ...BUILTIN_ROLES.flatMap((id) => [id, ROLE_NAMES[id], translate('en', ROLE_NAMES[id])]).map((s) =>
    s.toLowerCase(),
  ),
])

export async function get(canEdit: boolean): Promise<AccessData> {
  const sql = core()
  // versi dibaca lebih dulu: simpan orang lain di sela ini membuat versinya basi (409), bukan tertimpa
  const last = await repo.lastChange(sql)
  const [map, roles, counts] = await Promise.all([loadAccessMap(sql), loadRoles(sql), repo.userCounts()])
  return {
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      baseRole: r.baseRole,
      isBuiltin: r.isBuiltin,
      fullAccess: map[r.id]?.fullAccess ?? false,
      homeKey: map[r.id]?.homeKey ?? 'live',
      userCount: counts[r.id] ?? 0,
      keys: accessKeysOf(map, r.id),
    })),
    catalog: [...ACCESS_CATALOG],
    version: last.version,
    updatedAt: last.at?.toISOString() ?? null,
    updatedBy: last.byName,
    canEdit,
  }
}

function withTimeout<T>(p: Promise<T>, what: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: lewat ${NOTIFY_TIMEOUT_MS} ms`)), NOTIFY_TIMEOUT_MS)
  })
  return Promise.race([p, timeout])
    .then(() => undefined)
    .catch((err) => logger.warn({ err }, `hak akses tersimpan, ${what} gagal`))
    .finally(() => clearTimeout(timer))
}

/** Perubahan berlaku langsung: proses ini, proses lain (versi di Redis nomor 0), dan browser di semua site. */
async function announce(): Promise<void> {
  invalidateRoleAccess()
  await withTimeout(coreRedis().incr(KEYS.accessVersion), 'naikkan versi')
  await withTimeout(publishUiAll({ type: 'site_changed', data: { kind: 'access' } }), 'kirim event')
}

/** Data yang dilihat pengguna harus masih yang terakhir. Panggil sesudah role dikunci. */
async function assertFresh(tx: Tx, version: number): Promise<void> {
  const last = await repo.lastChange(tx)
  if (last.version === version) return
  throw new AppError(
    409,
    'ACCESS_STALE',
    tr(
      'Hak akses baru saja diubah {0}. Muat ulang untuk melihat versi terbaru.',
      last.byName ?? tr('pengguna lain'),
    ),
  )
}

/**
 * Simpan hak akses dengan cek versi: versi beda = 409 (tidak menimpa perubahan orang lain).
 * Tanpa perubahan: tidak menulis apa pun.
 */
export async function save(input: SaveAccessInput, actor: string): Promise<AccessData> {
  const changes: RoleChange[] = await core().begin(async (tx) => {
    await repo.lockRoles(tx)
    await assertFresh(tx, input.version)
    const current = await loadAccessMap(tx)
    const customName = new Map((await loadRoles(tx)).filter((r) => !r.isBuiltin).map((r) => [r.id, r.name]))
    const result = validateAccessSave(current, input.roles, PAGE_KEYS)
    if (!result.ok)
      throw new AppError(
        400,
        'ACCESS_INVALID',
        result.issues.map((i) => issueText(i, customName.get(i.roleId))).join(' '),
      )
    const changes = result.changes.map((c) => {
      const roleName = customName.get(c.roleId)
      return roleName ? { ...c, roleName } : c
    })
    for (const c of changes) {
      const r = input.roles.find((x) => x.id === c.roleId)
      if (!r) continue
      await repo.writeRoleAccess(tx, { roleId: c.roleId, keys: r.keys, homeKey: r.homeKey, actor })
    }
    if (changes.length > 0) {
      await insertCoreAudit(tx, {
        siteId: null,
        actor,
        action: 'access_update',
        entity: 'role',
        entityId: changes.map((c) => c.roleId).join(','),
        data: { changes },
      })
    }
    return changes
  })

  if (changes.length > 0) await announce()
  return get(true)
}

type RoleFields = CreateRoleInput

function auditRole(
  tx: Tx,
  action: AccessAction,
  id: RoleId,
  role: RoleFields & Partial<Pick<RoleEdit, 'previousName' | 'previousBaseRole'>>,
  actor: string,
): Promise<void> {
  return insertCoreAudit(tx, {
    siteId: null,
    actor,
    action,
    entity: 'role',
    entityId: id,
    data: role,
  })
}

/** Jalankan `write` yang menyimpan `name`; nama kembar (juga dengan role bawaan) jadi 409. */
async function withUniqueName<T>(name: string, write: () => Promise<T>): Promise<T> {
  const taken = () =>
    new AppError(409, 'ROLE_NAME_TAKEN', tr('Nama role {0} sudah dipakai. Pilih nama lain.', name))
  if (RESERVED_NAMES.has(name.toLowerCase())) throw taken()
  try {
    return await write()
  } catch (e) {
    const err = e as { code?: string; constraint_name?: string } | null
    if (err?.code === '23505' && err.constraint_name === 'role_name_key') throw taken()
    throw e
  }
}

/** Kunci semua role, lalu baca role buatan sendiri. Role bawaan dan role yang tidak ada ditolak. */
async function lockCustomRole(tx: Tx, id: RoleId): Promise<RoleFields> {
  await repo.lockRoles(tx)
  const role = (await loadRoles(tx)).find((r) => r.id === id)
  const entry = (await loadAccessMap(tx))[id]
  if (!role || !entry) throw Errors.notFound(tr('Role'))
  if (role.isBuiltin) {
    throw new AppError(400, 'ROLE_BUILTIN', tr('Role bawaan tidak bisa diubah namanya atau dihapus.'))
  }
  return {
    name: role.name,
    // dijaga CHECK role_base_role_check
    baseRole: role.baseRole as RoleFields['baseRole'],
    keys: [...entry.keys],
    homeKey: entry.homeKey,
  }
}

export async function createRole(input: CreateRoleInput, actor: string): Promise<AccessData> {
  // id tidak dari nama, jadi ganti nama tidak memutus akun yang memakainya
  const id = `c_${randomBytes(4).toString('hex')}`
  const role = { ...input, keys: [...new Set<AccessKey>(input.keys)] }
  await withUniqueName(role.name, () =>
    core().begin(async (tx) => {
      await repo.lockRoles(tx)
      const empty = { [id]: { fullAccess: false, homeKey: role.homeKey, keys: [] } }
      const result = validateAccessSave(empty, [{ ...role, id }], PAGE_KEYS)
      if (!result.ok) {
        throw new AppError(400, 'ACCESS_INVALID', result.issues.map((i) => issueText(i, role.name)).join(' '))
      }
      await repo.insertRole(tx, { ...role, id })
      await repo.writeRoleAccess(tx, { roleId: id, keys: role.keys, homeKey: role.homeKey, actor })
      await auditRole(tx, 'role_create', id, role, actor)
    }),
  )
  await announce()
  return get(true)
}

/**
 * Ganti nama dan role dasar, dengan cek versi seperti `save()`. Menu dan halaman awal lewat `save()`.
 * Tanpa perubahan: tidak menulis apa pun.
 */
export async function updateRole(
  id: RoleId,
  { version, ...input }: UpdateRoleInput,
  actor: string,
): Promise<AccessData> {
  const changed = await withUniqueName(input.name, () =>
    core().begin(async (tx) => {
      const role = await lockCustomRole(tx, id)
      await assertFresh(tx, version)
      if (role.name === input.name && role.baseRole === input.baseRole) return false
      await repo.updateRole(tx, { ...input, id, actor })
      const previous = { previousName: role.name, previousBaseRole: role.baseRole }
      await auditRole(tx, 'role_update', id, { ...role, ...input, ...previous }, actor)
      return true
    }),
  )
  if (changed) await announce()
  return get(true)
}

export async function deleteRole(id: RoleId, actor: string): Promise<AccessData> {
  let name = ''
  try {
    await core().begin(async (tx) => {
      const role = await lockCustomRole(tx, id)
      name = role.name
      await repo.deleteRole(tx, id)
      await auditRole(tx, 'role_delete', id, role, actor)
    })
  } catch (e) {
    if ((e as { code?: string } | null)?.code !== '23503') throw e
    throw new AppError(
      409,
      'ROLE_IN_USE',
      tr(
        'Role {0} masih dipakai {1} akun, termasuk akses yang nonaktif. Ganti role akun itu dulu di halaman Pengguna.',
        name,
        (await repo.usedByCounts())[id] ?? 0,
      ),
    )
  }
  await announce()
  return get(true)
}

export async function history(): Promise<AccessHistoryItem[]> {
  const rows = await repo.listHistory(HISTORY_LIMIT)
  return rows.map(({ id, ts, byName, action, data }) => ({
    id,
    at: ts.toISOString(),
    by: byName,
    action,
    roleName: data.name ?? null,
    roleEdit:
      data.name && data.baseRole && data.previousName && data.previousBaseRole
        ? {
            name: data.name,
            baseRole: data.baseRole,
            previousName: data.previousName,
            previousBaseRole: data.previousBaseRole,
          }
        : null,
    changes: data.changes ?? [],
  }))
}
