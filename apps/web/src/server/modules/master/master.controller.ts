import 'server-only'
import type { z } from 'zod'
import {
  delayCodeCreateSchema,
  delayCodeUpdateSchema,
  masterKeyParam,
  operatorCreateSchema,
  operatorUpdateSchema,
  quickMessageCreateSchema,
  quickMessageUpdateSchema,
  unitCreateSchema,
  unitUpdateSchema,
} from '@/lib/master-records'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import { xlsxResponse } from '../reports/excel'
import { delayCodes } from './master.repository'
import * as service from './master.service'

export async function delayCodesController() {
  await requireAccess()
  return ok(await delayCodes())
}

export async function quickMessagesController() {
  await requireAccess()
  return ok(await service.quickMessagesByKind())
}

export async function operatorsController() {
  await requireAccess()
  const { operators } = await import('./master.repository')
  return ok(await operators())
}

/** GET /api/master/overview. `format=xlsx` = Excel semua tab. */
export async function masterOverviewController(req: Request) {
  await requireAccess('master')
  if (new URL(req.url).searchParams.get('format') === 'xlsx') {
    const { exportMaster } = await import('./master-export')
    const { file, filename } = await exportMaster()
    return xlsxResponse(file, filename)
  }
  const repo = await import('./master.repository')
  const [units, operators, roads, geofences, codes, quickMessages, models] = await Promise.all([
    repo.unitsDetail(),
    repo.operatorsDetail(),
    repo.roadsDetail(),
    repo.geofencesDetail(),
    repo.delayCodesDetail(),
    repo.quickMessages(),
    repo.equipmentModels(),
  ])
  return ok({
    units,
    operators,
    roads,
    geofences: geofences.map((g) => ({ ...g, updatedAt: g.updatedAt.toISOString() })),
    delayCodes: codes,
    quickMessages,
    models,
  })
}

/**
 * Tambah / ubah / hapus satu jenis master data. Hak akses sama dengan material (`master`).
 * Kunci di URL dibuat huruf besar, sama seperti kunci saat dibuat.
 */
function crud<C extends z.ZodType, U extends z.ZodType>(
  create: C,
  update: U,
  fns: {
    create: (input: z.infer<C>, actor: string) => Promise<unknown>
    update: (key: string, input: z.infer<U>, actor: string) => Promise<unknown>
    remove: (key: string, actor: string) => Promise<unknown>
  },
) {
  const key = (raw: string) => masterKeyParam.parse(raw).toUpperCase()
  return {
    create: async (req: Request) => {
      const user = await requireAccess('master')
      return ok(await fns.create(await parseJson(req, create), user.userId), 201)
    },
    update: async (req: Request, raw: string) => {
      const user = await requireAccess('master')
      const k = key(raw)
      return ok(await fns.update(k, await parseJson(req, update), user.userId))
    },
    remove: async (raw: string) => {
      const user = await requireAccess('master')
      return ok(await fns.remove(key(raw), user.userId))
    },
  }
}

export const unitCrud = crud(unitCreateSchema, unitUpdateSchema, {
  create: service.createUnit,
  update: service.updateUnit,
  remove: service.removeUnit,
})
export const operatorCrud = crud(operatorCreateSchema, operatorUpdateSchema, {
  create: service.createOperator,
  update: service.updateOperator,
  remove: service.removeOperator,
})
export const delayCodeCrud = crud(delayCodeCreateSchema, delayCodeUpdateSchema, {
  create: service.createDelayCode,
  update: service.updateDelayCode,
  remove: service.removeDelayCode,
})
export const quickMessageCrud = crud(quickMessageCreateSchema, quickMessageUpdateSchema, {
  create: service.createQuickMessage,
  update: service.updateQuickMessage,
  remove: service.removeQuickMessage,
})
