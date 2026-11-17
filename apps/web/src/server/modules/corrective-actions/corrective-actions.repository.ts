import 'server-only'
import { db } from '../../db'
import type { ActionStatus } from './corrective-actions.schema'

export type ActionRow = {
  id: number
  problemKey: string
  problemLabel: string
  title: string
  description: string | null
  pic: string
  dueDate: string
  status: ActionStatus
  baselineHours: number
  baselineWindowH: number
  createdBy: string | null
  createdByName: string | null
  createdAt: Date
  updatedAt: Date
  doneAt: Date | null
}

const SELECT = (sql: ReturnType<typeof db>) => sql`
  SELECT a.id::int AS id, a.problem_key, a.problem_label, a.title, a.description, a.pic, a.due_date::text AS due_date,
         a.status, a.baseline_hours::float8 AS baseline_hours, a.baseline_window_h::float8 AS baseline_window_h,
         a.created_by, u.full_name AS created_by_name, a.created_at, a.updated_at, a.done_at
  FROM corrective_action a LEFT JOIN app_user u ON u.id = a.created_by`

/** Belum selesai dulu (jatuh tempo terdekat), lalu yang selesai terbaru. */
export async function list(limit = 100): Promise<ActionRow[]> {
  const sql = db()
  return sql<ActionRow[]>`
    ${SELECT(sql)}
    ORDER BY (a.status = 'done'), CASE WHEN a.status = 'done' THEN NULL ELSE a.due_date END, a.done_at DESC, a.id DESC
    LIMIT ${limit}`
}

export async function find(id: number): Promise<ActionRow | null> {
  const sql = db()
  const [row] = await sql<ActionRow[]>`${SELECT(sql)} WHERE a.id = ${id}`
  return row ?? null
}

export async function insert(a: {
  problemKey: string
  problemLabel: string
  title: string
  description: string | null
  pic: string
  dueDate: string
  baselineHours: number
  baselineWindowH: number
  createdBy: string
  at: Date
}): Promise<number> {
  const [row] = await db()<{ id: number }[]>`
    INSERT INTO corrective_action (problem_key, problem_label, title, description, pic, due_date,
      baseline_hours, baseline_window_h, created_by, created_at, updated_at)
    VALUES (${a.problemKey}, ${a.problemLabel}, ${a.title}, ${a.description}, ${a.pic}, ${a.dueDate},
      ${a.baselineHours}, ${a.baselineWindowH}, ${a.createdBy}, ${a.at}, ${a.at})
    RETURNING id::int AS id`
  if (!row) throw new Error('insert corrective_action tanpa id')
  return row.id
}

/**
 * Ubah cuma kolom yang dikirim, satu statement: edit field beda dari dua orang tidak saling nimpa (#47).
 * `description` undefined = tetap, '' = dikosongkan. Selesai: jam selesai tercatat sekali; dibuka lagi: dikosongkan.
 */
export async function update(
  id: number,
  p: Partial<Pick<ActionRow, 'title' | 'pic' | 'dueDate' | 'status'>> & { description?: string },
  at: Date,
): Promise<boolean> {
  const rows = await db()`
    UPDATE corrective_action SET
      title = coalesce(${p.title ?? null}, title),
      description = CASE WHEN ${p.description !== undefined} THEN ${p.description || null} ELSE description END,
      pic = coalesce(${p.pic ?? null}, pic),
      due_date = coalesce(${p.dueDate ?? null}::date, due_date),
      status = coalesce(${p.status ?? null}, status),
      done_at = CASE WHEN coalesce(${p.status ?? null}, status) = 'done' THEN coalesce(done_at, ${at}) ELSE NULL END,
      updated_at = ${at}
    WHERE id = ${id}
    RETURNING id`
  return rows.length > 0
}
