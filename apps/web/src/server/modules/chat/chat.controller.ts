import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { broadcastSchema, conversationIdSchema, sendMessageSchema } from './chat.schema'
import * as service from './chat.service'

export async function conversationsController() {
  await requireAccess('chat')
  return ok(await service.conversations())
}

export async function messagesController(rawId: string) {
  await requireAccess('chat')
  return ok(await service.messages(conversationIdSchema.parse(decodeURIComponent(rawId))))
}

export async function sendController(req: Request, rawId: string) {
  const user = await requireAccess('chat')
  const id = conversationIdSchema.parse(decodeURIComponent(rawId))
  return ok(await service.sendFromDispatcher(id, await parseJson(req, sendMessageSchema), user.userId), 201)
}

export async function readController(rawId: string) {
  await requireAccess('chat')
  return ok(await service.read(conversationIdSchema.parse(decodeURIComponent(rawId)), 'dispatcher'))
}

export async function broadcastController(req: Request) {
  const user = await requireAccess('chat')
  return ok(await service.broadcast(await parseJson(req, broadcastSchema), user.userId), 201)
}
