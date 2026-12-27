import 'server-only'
import { channelsFor, type UiEvent } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { Errors } from '../../http'
import { publishUi } from '../../ops'
import { redis } from '../../redis'
import { currentSite } from '../../site-context'
import { siteNow } from '../units/units.controller'
import {
  broadcastTargets,
  conversationExists,
  insertMessage,
  listConversations,
  listMessages,
  type MessageDto,
  markRead,
} from './chat.repository'
import type { BroadcastInput, SendMessageInput } from './chat.schema'

async function publishMessage(m: MessageDto, unitIds: string[]) {
  const ev: UiEvent = { type: 'message', data: m as unknown as Record<string, unknown> }
  const raw = JSON.stringify(ev)
  const { uiEvents, uiUnit } = channelsFor(currentSite().id)
  const p = redis().pipeline().publish(uiEvents, raw)
  for (const id of unitIds) p.publish(uiUnit(id), raw)
  await p.exec()
}

export async function conversations() {
  return listConversations()
}

export async function messages(conversationId: string) {
  if (!(await conversationExists(conversationId))) throw Errors.notFound(tr('Percakapan'))
  return listMessages(conversationId)
}

/** Dispatcher kirim pesan ke satu unit. */
export async function sendFromDispatcher(conversationId: string, input: SendMessageInput, userId: string) {
  if (!conversationId.startsWith('unit:'))
    throw Errors.badRequest(tr('Untuk semua unit atau satu fleet, pakai Broadcast.'))
  if (!(await conversationExists(conversationId))) throw Errors.notFound(tr('Percakapan'))
  const unitId = conversationId.slice(5)
  const { message: m, created } = await insertMessage(db(), {
    conversationId,
    senderKind: 'dispatcher',
    senderUserId: userId,
    senderUnitId: null,
    operatorId: null,
    body: input.body,
    quickCode: input.quickCode ?? null,
    at: await siteNow(),
    clientId: input.clientId ?? null,
  })
  if (created) await publishMessage(m, [unitId])
  return m
}

/** Operator kirim pesan dari tablet. `at` = jam operator menekan tombol, untuk kiriman tertunda. */
export async function sendFromOperator(
  unitId: string,
  operatorId: string,
  input: SendMessageInput,
  at?: Date,
) {
  const conversationId = `unit:${unitId}`
  if (!(await conversationExists(conversationId))) throw Errors.notFound(tr('Percakapan unit'))
  const { message: m, created } = await insertMessage(db(), {
    conversationId,
    senderKind: 'operator',
    senderUserId: null,
    senderUnitId: unitId,
    operatorId,
    body: input.body,
    quickCode: input.quickCode ?? null,
    at: at ?? (await siteNow()),
    clientId: input.clientId ?? null,
  })
  if (created) await publishMessage(m, [unitId])
  return m
}

export async function broadcast(input: BroadcastInput, userId: string) {
  const conversationId = `broadcast:${input.target}`
  if (!(await conversationExists(conversationId))) throw Errors.notFound(tr('Kanal broadcast'))
  const targets = await broadcastTargets(input.target)
  const { message: m, created } = await insertMessage(db(), {
    conversationId,
    senderKind: 'dispatcher',
    senderUserId: userId,
    senderUnitId: null,
    operatorId: null,
    body: input.body,
    quickCode: input.quickCode ?? null,
    at: await siteNow(),
    clientId: input.clientId ?? null,
  })
  if (created) await publishMessage(m, targets)
  return { message: m, recipients: targets.length }
}

/** Pembaca menandai pesan lawan sudah dibaca, lalu kabari pengirim. */
export async function read(conversationId: string, reader: 'dispatcher' | 'operator') {
  const at = await siteNow()
  const ids = await markRead(conversationId, reader === 'dispatcher' ? 'operator' : 'dispatcher', at)
  if (ids.length > 0) {
    const ev: UiEvent = {
      type: 'message',
      data: { kind: 'read', conversationId, ids, readAt: at.toISOString(), reader },
    }
    await publishUi(ev, conversationId.startsWith('unit:') ? conversationId.slice(5) : undefined)
  }
  return { read: ids.length }
}
