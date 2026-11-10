import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { replacementsQuerySchema, replaceSchema, returnLoaderSchema } from './replacements.schema'
import * as service from './replacements.service'

export async function replacementsController(req: Request) {
  await requireAccess('dispatch')
  const { unitId } = replacementsQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))
  return NextResponse.json(
    { data: await service.replacements(unitId) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function replaceController(req: Request) {
  const user = await requireAccess('dispatch')
  return ok(await service.replace(await parseJson(req, replaceSchema), user.userId))
}

export async function returnLoaderController(req: Request) {
  const user = await requireAccess('dispatch')
  const { breakdownId } = await parseJson(req, returnLoaderSchema)
  return ok(await service.returnLoader(breakdownId, user.userId))
}
