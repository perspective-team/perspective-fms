import 'server-only'
import { ok, parseJson, parseJsonOrEmpty } from '../../http'
import { sendMessageSchema } from '../chat/chat.schema'
import { photoResponse } from '../operators/operators.controller'
import * as operators from '../operators/operators.service'
import {
  fitCheckSchema,
  loginSchema,
  p2hSchema,
  shiftEndSchema,
  statusSchema,
  syncSchema,
  tabletBreakdownSchema,
  tabletUnitIdSchema,
} from './tablet.schema'
import * as service from './tablet.service'
import { cookieOwner, reportBreakdownOnce, setStatusOnce, sync } from './tablet-sync'

export async function unitsController() {
  return ok(await service.units())
}

export async function rosterController(req: Request) {
  const unitId = tabletUnitIdSchema.parse(new URL(req.url).searchParams.get('unit'))
  return ok(await service.rosterFor(unitId))
}

/**
 * GET /api/tablet/operators/:id/photo?unit=DT-101&v=<photoUpdatedAt>: foto di daftar nama layar login, sebelum ada
 * sesi. Cuma operator yang tampil di daftar unit itu (404 selain itu).
 */
export async function rosterPhotoController(req: Request, rawId: string) {
  const unitId = tabletUnitIdSchema.parse(new URL(req.url).searchParams.get('unit'))
  const operatorId = loginSchema.shape.operatorId.parse(rawId)
  return photoResponse(await service.rosterPhoto(unitId, operatorId))
}

export async function loginController(req: Request) {
  const b = await parseJson(req, loginSchema)
  return ok(await service.login(b.unitId, b.operatorId, b.pin))
}

export async function logoutController() {
  return ok(await service.logout())
}

export async function stateController() {
  return ok(await service.state(await service.requireTablet()))
}

/** GET /api/tablet/photo: foto operator sesi tablet ini saja (404 kalau belum ada), URL memakai `?v=`. */
export async function photoController() {
  const t = await service.requireTablet()
  return photoResponse(await operators.photo(t.operatorId))
}

export async function p2hController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJson(req, p2hSchema)
  return ok(await service.p2h(t, b.items, b.reasons, b.note, b.hm))
}

export async function fitCheckController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJson(req, fitCheckSchema)
  return ok(await service.fitCheck(t, b.answers))
}

export async function shiftSummaryController() {
  return ok(await service.shiftSummary(await service.requireTablet()))
}

/**
 * `hm` dari isian operator (kolom sudah terisi HM sistem). Tanpa isi sama sekali (tablet versi 15 Des) atau
 * `{}`: HM akhir diambil sistem.
 */
export async function shiftEndController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJsonOrEmpty(req, shiftEndSchema)
  return ok(await service.shiftEnd(t, b.hm, b.confirmLargeGap))
}

export async function statusController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJson(req, statusSchema)
  return ok(await setStatusOnce(t, b))
}

/** POST /api/tablet/sync: kiriman tertunda. Tidak lewat `requireTablet`: sesi yang sudah ditutup tetap boleh mencatat. */
export async function syncController(req: Request) {
  const t = await cookieOwner()
  const b = await parseJson(req, syncSchema)
  return ok(await sync(t, b.items))
}

export async function startWorkController() {
  return ok(await service.startWork(await service.requireTablet()))
}

export async function breakdownController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJson(req, tabletBreakdownSchema)
  return ok(await reportBreakdownOnce(t, b), 201)
}

export async function messageController(req: Request) {
  const t = await service.requireTablet()
  const b = await parseJson(req, sendMessageSchema)
  return ok(await service.sendMessage(t, b.body, b.quickCode ?? null, b.clientId), 201)
}

export async function readController() {
  return ok(await service.readMessages(await service.requireTablet()))
}
