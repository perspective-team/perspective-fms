/**
 * Akun dengan password sendiri (bukan password demo): akun developer di seed, dan `make user-add`.
 */
import { ROLES } from '@fms/shared'
import type { UsersFile } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import type { Db } from '../client'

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

/** Buat atau perbarui satu akun control room (hash bcrypt, aktif), dicatat di audit_log sebagai `cli`. */
export async function addUser(
  sql: Db,
  p: { username: string; role: string; name: string; title: string | null; password: string },
): Promise<'created' | 'updated'> {
  const id = p.username.trim().toLowerCase()
  if (!USERNAME.test(id)) {
    throw new Error(
      `Username ${id} tidak valid. Pakai 3 sampai 32 huruf kecil, angka, titik, garis bawah, atau strip.`,
    )
  }
  if (!(ROLES as readonly string[]).includes(p.role)) {
    throw new Error(`Role ${p.role} tidak dikenal. Pilih salah satu: ${ROLES.join(', ')}.`)
  }
  const name = p.name.trim()
  if (!name) throw new Error('Nama wajib diisi.')
  const hash = await bcrypt.hash(p.password, 10)
  const [row] = await sql<{ inserted: boolean }[]>`
    INSERT INTO app_user (id, full_name, role, title, password_hash, is_active)
    VALUES (${id}, ${name}, ${p.role}, ${p.title}, ${hash}, true)
    ON CONFLICT (id) DO UPDATE SET
      full_name = EXCLUDED.full_name, role = EXCLUDED.role, title = EXCLUDED.title,
      password_hash = EXCLUDED.password_hash, is_active = true
    RETURNING (xmax = 0) AS inserted`
  const result = row?.inserted ? 'created' : 'updated'
  await sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
    VALUES ('cli', ${result === 'created' ? 'user_add' : 'user_update'}, 'app_user', ${id},
            ${sql.json({ role: p.role, name })})`
  return result
}
