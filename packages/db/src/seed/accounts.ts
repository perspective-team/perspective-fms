/** Akun dari `users.json` ke schema core. Tidak pernah menimpa akun atau akses yang sudah ada. */
import type { UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import type { Db } from '../client'
import { isGlobalRole, requireSite, selectSeedUsers } from './user'

export async function seedAccounts(
  core: Db,
  siteId: string,
  users: UsersFile,
  env: Record<string, string | undefined>,
): Promise<{ created: number; skipped: { username: string; reason: string }[] }> {
  await requireSite(core, siteId)
  const { create, skipped } = selectSeedUsers(users.users, env)
  const demoHash = await bcrypt.hash(users.password_demo, 10)
  let created = 0
  for (const { user, password } of create) {
    const rows = await core`INSERT INTO core.account ${core({
      id: user.username,
      fullName: user.name,
      title: user.title,
      passwordHash: password === null ? demoHash : await bcrypt.hash(password, 10),
      globalRole: isGlobalRole(user.role) ? user.role : null,
      isDemo: password === null,
    })} ON CONFLICT DO NOTHING RETURNING id`
    created += rows.length
    // username demo bisa sudah dipakai orang sungguhan: akun itu tidak boleh dapat akses ke site ini.
    // FOR SHARE: menunggu user-add yang sedang berjalan, lalu is_demo dicek ulang
    await core`INSERT INTO core.account_site (account_id, site_id, role_id)
      SELECT id, ${siteId}, ${user.role} FROM core.account WHERE id = ${user.username} AND is_demo FOR SHARE
      ON CONFLICT DO NOTHING`
  }
  // akun yang sudah ada tidak butuh password dari env lagi
  const existing = await core<{ id: string }[]>`
    SELECT id FROM core.account WHERE id = ANY(${skipped.map((s) => s.username)})`
  return { created, skipped: skipped.filter((s) => !existing.some((e) => e.id === s.username)) }
}
