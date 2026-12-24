import 'server-only'
import { insertCoreAudit, loadAccessMap, loadRoles } from '@fms/db'
import { accessKeysOf, validateAccessSave } from '@fms/domain'
import { ACCESS_CATALOG, type AccessData, type AccessHistoryItem, KEYS, type RoleChange } from '@fms/shared'
import { issueText } from '@/lib/access-text'
import { tr } from '@/lib/i18n'
import { PAGE_KEYS } from '@/lib/nav'
import { invalidateRoleAccess } from '../../auth/access'
import { core } from '../../core-db'
import { AppError } from '../../http'
import { logger } from '../../logger'
import { publishUiAll } from '../../ops'
import { coreRedis } from '../../redis'
import * as repo from './access.repository'
import type { SaveAccessInput } from './access.schema'

const HISTORY_LIMIT = 20
/** Batas tunggu Redis setelah simpan; DB sudah tersimpan, proses lain jatuh ke muat ulang 30 detik. */
const NOTIFY_TIMEOUT_MS = 1_000

export async function get(): Promise<AccessData> {
  const sql = core()
  const [map, roles, counts, last] = await Promise.all([
    loadAccessMap(sql),
    loadRoles(sql),
    repo.userCounts(),
    repo.lastChange(sql),
  ])
  return {
    roles: roles.map((r) => ({
      id: r.id,
      name: r.name,
      fullAccess: map[r.id]?.fullAccess ?? false,
      homeKey: map[r.id]?.homeKey ?? 'live',
      userCount: counts[r.id] ?? 0,
      keys: accessKeysOf(map, r.id),
    })),
    catalog: [...ACCESS_CATALOG],
    version: last.version,
    updatedAt: last.at?.toISOString() ?? null,
    updatedBy: last.byName,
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

/**
 * Simpan hak akses dengan cek versi: versi beda = 409 (tidak menimpa perubahan orang lain).
 * Tanpa perubahan: tidak menulis apa pun.
 */
export async function save(input: SaveAccessInput, actor: string): Promise<AccessData> {
  const changes: RoleChange[] = await core().begin(async (tx) => {
    await repo.lockRoles(tx)
    const last = await repo.lastChange(tx)
    if (last.version !== input.version) {
      throw new AppError(
        409,
        'ACCESS_STALE',
        tr(
          'Hak akses baru saja diubah {0}. Muat ulang untuk melihat versi terbaru.',
          last.byName ?? tr('pengguna lain'),
        ),
      )
    }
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

  if (changes.length > 0) {
    invalidateRoleAccess()
    await withTimeout(coreRedis().incr(KEYS.accessVersion), 'naikkan versi')
    await withTimeout(publishUiAll({ type: 'site_changed', data: { kind: 'access' } }), 'kirim event')
  }
  return get()
}

export async function history(): Promise<AccessHistoryItem[]> {
  const rows = await repo.listHistory(HISTORY_LIMIT)
  return rows.map((r) => ({
    id: r.id,
    at: r.ts.toISOString(),
    by: r.byName,
    changes: r.data.changes ?? [],
  }))
}
