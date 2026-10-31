import 'server-only'
import type { Role } from '@fms/shared'
import { db } from '../../db'

export type UserRow = {
  id: string
  fullName: string
  role: Role
  title: string | null
  passwordHash: string
  isActive: boolean
}

export async function findUserById(id: string): Promise<UserRow | null> {
  const sql = db()
  const [row] = await sql<UserRow[]>`
    SELECT id, full_name, role, title, password_hash, is_active FROM app_user WHERE id = ${id}`
  return row ?? null
}

export async function insertAudit(actor: string | null, action: string, data: Record<string, unknown>) {
  const sql = db()
  await sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
            VALUES (${actor}, ${action}, 'app_user', ${actor}, ${sql.json(data as never)})`
}
