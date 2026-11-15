import 'server-only'
import type { OperatorProfileInput } from '@/lib/master-records'
import { db, type Tx } from '../../db'

export type OperatorCard = {
  id: string
  name: string
  employeeNo: string | null
  crew: string
  role: string
  title: string | null
  isActive: boolean
  /** unit roster (default per crew), dipisah koma */
  units: string | null
  photoUpdatedAt: Date | null
  /** perubahan terakhir: foto atau data (audit_log), null kalau belum pernah diubah sejak seed */
  updatedAt: Date | null
}

/** Daftar menu Operator. Tanpa sim_profile, PIN, dan isi foto (cuma waktu ubah foto untuk cache). */
export async function list(): Promise<OperatorCard[]> {
  return db()<OperatorCard[]>`
    SELECT o.id, o.full_name AS name, o.employee_no, o.crew, o.role, o.title, o.is_active,
           (SELECT string_agg(r.unit_id, ', ' ORDER BY r.unit_id) FROM unit_roster r
             WHERE r.operator_id = o.id) AS units,
           o.photo_updated_at,
           greatest(o.photo_updated_at,
             (SELECT max(a.ts) FROM audit_log a WHERE a.entity = 'operator' AND a.entity_id = o.id)
           ) AS updated_at
    FROM operator o
    ORDER BY o.is_active DESC, o.crew, o.id`
}

export async function photo(id: string) {
  const [r] = await db()<{ photo: Buffer; photoMime: string; photoUpdatedAt: Date }[]>`
    SELECT photo, photo_mime, photo_updated_at FROM operator WHERE id = ${id} AND photo IS NOT NULL`
  return r ?? null
}

export async function updateProfile(tx: Tx, id: string, p: OperatorProfileInput): Promise<boolean> {
  const rows = await tx`
    UPDATE operator SET full_name = ${p.name}, employee_no = ${p.employeeNo}, updated_at = now()
    WHERE id = ${id} RETURNING id`
  return rows.length > 0
}

/** `bytes` null = hapus foto. Mengembalikan waktu ubah, null kalau operator tidak ada. */
export async function setPhoto(
  tx: Tx,
  id: string,
  bytes: Uint8Array | null,
  mime: string | null,
): Promise<{ photoUpdatedAt: Date | null } | null> {
  const [r] = await tx<{ photoUpdatedAt: Date | null }[]>`
    UPDATE operator SET photo = ${bytes}, photo_mime = ${mime},
      photo_updated_at = ${bytes ? tx`now()` : null}
    WHERE id = ${id} RETURNING photo_updated_at`
  return r ?? null
}

export async function audit(
  tx: Tx,
  actor: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, ${action}, 'operator', ${id}, ${tx.json(data as never)})`
}
