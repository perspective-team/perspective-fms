import 'server-only'
import type { Db } from '@fms/db'
import { db } from '../../db'

export type MessageDto = {
  id: number
  conversationId: string
  senderKind: 'dispatcher' | 'operator' | 'system'
  senderUserId: string | null
  senderUnitId: string | null
  senderName: string | null
  body: string
  quickCode: string | null
  createdAt: string
  readAt: string | null
}

export type ConversationDto = {
  id: string
  kind: 'unit' | 'broadcast'
  unitId: string | null
  fleetId: string | null
  title: string
  lastMessageAt: string | null
  lastBody: string | null
  lastSenderKind: string | null
  unread: number
}

type MsgRow = Omit<MessageDto, 'createdAt' | 'readAt'> & { createdAt: Date; readAt: Date | null }

const MSG_COLS = `m.id, m.conversation_id, m.sender_kind, m.sender_user_id, m.sender_unit_id,
  coalesce(u.full_name, o.full_name) AS sender_name, m.body, m.quick_code, m.created_at, m.read_at`

function toDto(r: MsgRow): MessageDto {
  return { ...r, createdAt: r.createdAt.toISOString(), readAt: r.readAt?.toISOString() ?? null }
}

export async function listConversations(): Promise<ConversationDto[]> {
  const rows = await db()<(Omit<ConversationDto, 'lastMessageAt'> & { lastMessageAt: Date | null })[]>`
    SELECT c.id, c.kind, c.unit_id, c.fleet_id, c.title, c.last_message_at,
           lm.body AS last_body, lm.sender_kind AS last_sender_kind,
           (SELECT count(*)::int FROM message x
             WHERE x.conversation_id = c.id AND x.sender_kind = 'operator' AND x.read_at IS NULL) AS unread
    FROM conversation c
    LEFT JOIN LATERAL (SELECT body, sender_kind FROM message WHERE conversation_id = c.id
                       ORDER BY created_at DESC, id DESC LIMIT 1) lm ON true
    ORDER BY (c.kind = 'broadcast') DESC, c.last_message_at DESC NULLS LAST, c.id`
  return rows.map((r) => ({ ...r, lastMessageAt: r.lastMessageAt?.toISOString() ?? null }))
}

export async function listMessages(conversationId: string, limit = 100): Promise<MessageDto[]> {
  const sql = db()
  const rows = await sql<MsgRow[]>`
    SELECT ${sql.unsafe(MSG_COLS)} FROM message m
    LEFT JOIN app_user u ON u.id = m.sender_user_id
    LEFT JOIN operator o ON o.id = (m.meta->>'operatorId')
    WHERE m.conversation_id = ${conversationId}
    ORDER BY m.created_at DESC, m.id DESC LIMIT ${limit}`
  return rows.reverse().map(toDto)
}

export async function conversationExists(id: string): Promise<boolean> {
  const [r] = await db()<{ id: string }[]>`SELECT id FROM conversation WHERE id = ${id}`
  return !!r
}

export async function insertMessage(
  sql: Db,
  m: {
    conversationId: string
    senderKind: MessageDto['senderKind']
    senderUserId: string | null
    senderUnitId: string | null
    operatorId: string | null
    body: string
    quickCode: string | null
    at: Date
    clientId?: string | null
  },
): Promise<{ message: MessageDto; created: boolean }> {
  const clientId = m.clientId ?? null
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO message (conversation_id, sender_kind, sender_user_id, sender_unit_id, body, quick_code, created_at,
                         meta, client_id)
    VALUES (${m.conversationId}, ${m.senderKind}, ${m.senderUserId}, ${m.senderUnitId}, ${m.body}, ${m.quickCode},
            ${m.at}, ${sql.json({ operatorId: m.operatorId } as never)}, ${clientId})
    ON CONFLICT (conversation_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
    RETURNING id`
  if (row)
    await sql`UPDATE conversation SET last_message_at = greatest(last_message_at, ${m.at}) WHERE id = ${m.conversationId}`
  // kirim ulang dengan client id yang sama: pesan yang sudah tersimpan
  const [full] = await sql<MsgRow[]>`
    SELECT ${sql.unsafe(MSG_COLS)} FROM message m
    LEFT JOIN app_user u ON u.id = m.sender_user_id
    LEFT JOIN operator o ON o.id = (m.meta->>'operatorId')
    WHERE ${row ? sql`m.id = ${row.id}` : sql`m.conversation_id = ${m.conversationId} AND m.client_id = ${clientId}`}`
  if (!full) throw new Error('Pesan gagal disimpan')
  return { message: toDto(full), created: !!row }
}

/** Pesan dengan client id ini sudah tersimpan. */
export async function messageSent(conversationId: string, clientId: string): Promise<boolean> {
  const [r] = await db()`
    SELECT 1 FROM message WHERE conversation_id = ${conversationId} AND client_id = ${clientId}`
  return !!r
}

/** Tandai pesan dari sisi lawan sudah dibaca. */
export async function markRead(
  conversationId: string,
  fromKind: 'operator' | 'dispatcher',
  at: Date,
): Promise<number[]> {
  const rows = await db()<{ id: number }[]>`
    UPDATE message SET read_at = ${at}
    WHERE conversation_id = ${conversationId} AND sender_kind = ${fromKind} AND read_at IS NULL
    RETURNING id`
  return rows.map((r) => r.id)
}

/** Unit tujuan broadcast (fleet tertentu atau semua unit yang punya tablet). */
export async function broadcastTargets(target: string): Promise<string[]> {
  const sql = db()
  const rows =
    target === 'all'
      ? await sql<{ id: string }[]>`SELECT id FROM unit WHERE is_active AND devices->>'tablet' IS NOT NULL`
      : await sql<{ id: string }[]>`
          SELECT fa.unit_id AS id FROM fleet_assignment fa WHERE fa.fleet_id = ${target} AND fa.ended_at IS NULL
          UNION SELECT loader_unit_id FROM fleet WHERE id = ${target}`
  return rows.map((r) => r.id)
}
