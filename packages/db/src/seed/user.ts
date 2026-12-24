/**
 * Akun dengan password sendiri (bukan password demo): akun developer di seed, dan `make user-add`.
 */
import { BUILTIN_ROLES } from '@fms/shared'
import type { UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import type { Db } from '../client'
import { insertCoreAudit } from '../repo/core'

const MIN_LENGTH = 12
/** batas bcrypt: byte setelah ke-72 diabaikan diam-diam */
const MAX_BYTES = 72

function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_LENGTH) return `minimal ${MIN_LENGTH} karakter`
  if (Buffer.byteLength(pw, 'utf8') > MAX_BYTES) return `maksimal ${MAX_BYTES} byte`
  return null
}

/** Pesan error untuk password baru dari `FMS_NEW_PASSWORD`, atau null kalau boleh dipakai. */
export function checkNewPassword(pw: string | undefined): string | null {
  if (!pw) return 'FMS_NEW_PASSWORD kosong. Isi dulu: read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD'
  const p = passwordProblem(pw)
  return p ? `Password di FMS_NEW_PASSWORD ${p}.` : null
}

type SeedUser = UsersFile['users'][number]

/**
 * Pilih user yang dibuat seed. User dengan `password_env` cuma dibuat kalau env itu terisi dan cukup panjang;
 * `password: null` = pakai password demo.
 */
export function selectSeedUsers(
  users: readonly SeedUser[],
  env: Record<string, string | undefined>,
): {
  create: { user: SeedUser; password: string | null }[]
  skipped: { username: string; reason: string }[]
} {
  const create: { user: SeedUser; password: string | null }[] = []
  const skipped: { username: string; reason: string }[] = []
  for (const user of users) {
    if (!user.password_env) {
      create.push({ user, password: null })
      continue
    }
    const pw = env[user.password_env]
    if (!pw) {
      skipped.push({ username: user.username, reason: `${user.password_env} kosong di .env` })
      continue
    }
    const p = passwordProblem(pw)
    if (p) {
      skipped.push({ username: user.username, reason: `${user.password_env} ${p}` })
      continue
    }
    create.push({ user, password: pw })
  }
  return { create, skipped }
}

const USERNAME = /^[a-z0-9._-]{3,32}$/

/** Role yang membuka semua site: disimpan di `account.global_role`, tanpa baris `account_site`. */
export const isGlobalRole = (role: string): boolean => role === 'developer' || role === 'central_admin'

export async function requireSite(core: Db, siteId: string): Promise<void> {
  const [site] = await core`SELECT 1 FROM core.site WHERE id = ${siteId}`
  if (!site) throw new Error(`Site ${siteId} belum terdaftar. Jalankan \`make site-add SITE=${siteId}\`.`)
}

/**
 * Buat atau perbarui satu akun control room (hash bcrypt, aktif) dengan akses ke satu site, dicatat di
 * `core.audit_log` sebagai `cli`. Tidak pernah diam-diam memberi atau menghidupkan akses di site lain: username
 * orang yang aktif di site lain ditolak kecuali `same` (orangnya sama, akses di sana tetap), sedangkan akun demo,
 * akun nonaktif, dan akun yang turun dari role global kehilangan akses di site lain.
 */
export async function addUser(
  core: Db,
  siteId: string,
  p: { username: string; role: string; name: string; title: string | null; password: string; same: boolean },
): Promise<'created' | 'updated'> {
  const id = p.username.trim().toLowerCase()
  if (!USERNAME.test(id)) {
    throw new Error(
      `Username ${id} tidak valid. Pakai 3 sampai 32 huruf kecil, angka, titik, garis bawah, atau strip.`,
    )
  }
  if (!(BUILTIN_ROLES as readonly string[]).includes(p.role)) {
    throw new Error(`Role ${p.role} tidak dikenal. Pilih salah satu: ${BUILTIN_ROLES.join(', ')}.`)
  }
  const name = p.name.trim()
  if (!name) throw new Error('Nama wajib diisi.')
  const hash = await bcrypt.hash(p.password, 10)
  const globalRole = isGlobalRole(p.role) ? p.role : null

  return core.begin(async (t) => {
    const tx = t as unknown as Db
    await requireSite(tx, siteId)
    const [old] = await tx<{ isActive: boolean; isDemo: boolean; globalRole: string | null }[]>`
      SELECT is_active, is_demo, global_role FROM core.account WHERE id = ${id} FOR UPDATE`
    // site lain yang ikut berubah (nama, password, atau akses di sana). Role global membuka semua site, tidak didaftar
    const others = old?.globalRole
      ? []
      : (
          await tx<{ siteId: string }[]>`SELECT site_id FROM core.account_site
            WHERE account_id = ${id} AND site_id <> ${siteId} AND is_active ORDER BY site_id`
        ).map((o) => o.siteId)
    if (!old) {
      await tx`INSERT INTO core.account (id, full_name, title, password_hash, global_role)
        VALUES (${id}, ${name}, ${p.title}, ${hash}, ${globalRole})`
    } else {
      if (!old.isActive || old.isDemo) {
        await tx`UPDATE core.account_site SET is_active = false WHERE account_id = ${id} AND site_id <> ${siteId}`
      } else if (!p.same && others.length > 0) {
        throw new Error(
          `Username ${id} sudah dipakai orang di site ${others.join(', ')}. Orang lain: pakai username lain. Orang yang sama: ulangi dengan --same (make user-add ... SAME=1), nama dan password berubah untuk semua site.`,
        )
      }
      await tx`UPDATE core.account SET full_name = ${name}, title = ${p.title}, password_hash = ${hash},
        global_role = ${globalRole}, is_active = true, is_demo = false WHERE id = ${id}`
    }
    if (!globalRole) {
      // turun dari role global: baris nonaktif di semua site supaya namanya tetap tampil di riwayat site itu.
      // Akses dari sebelum jadi global ikut dimatikan, tidak hidup lagi diam-diam
      if (old?.globalRole)
        await tx`INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
          SELECT ${id}, id, ${p.role}, false FROM core.site
          ON CONFLICT (account_id, site_id) DO UPDATE SET role_id = EXCLUDED.role_id, is_active = false`
      await tx`INSERT INTO core.account_site (account_id, site_id, role_id)
        VALUES (${id}, ${siteId}, ${p.role})
        ON CONFLICT (account_id, site_id) DO UPDATE SET role_id = EXCLUDED.role_id, is_active = true`
    }
    await insertCoreAudit(tx, {
      siteId: globalRole || old?.globalRole || others.length > 0 ? null : siteId,
      actor: 'cli',
      action: old ? 'user_update' : 'user_add',
      entity: 'app_user',
      entityId: id,
      data: {
        role: p.role,
        name,
        ...(old && old.globalRole !== globalRole ? { previousGlobalRole: old.globalRole } : {}),
        ...(old && !old.isActive ? { reactivated: true } : {}),
        ...(others.length > 0 ? { site: siteId, otherSites: others } : {}),
      },
    })
    return old ? 'updated' : 'created'
  })
}
