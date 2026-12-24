import 'server-only'
import type { Role } from '@fms/shared'
import { db } from '../../db'

export type UserRow = {
  id: string
  fullName: string
  role: Role
  title: string | null
  isActive: boolean
}

/** Role dan status akun di site aktif. Null kalau akun tidak punya akses ke site ini. */
export async function findUserById(id: string): Promise<UserRow | null> {
  const sql = db()
  const [row] = await sql<UserRow[]>`
    SELECT id, full_name, role, title, is_active FROM app_user WHERE id = ${id}`
  return row ?? null
}
