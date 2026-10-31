import 'server-only'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { delayCodes } from './master.repository'

export async function delayCodesController() {
  await requireAccess()
  return ok(await delayCodes())
}

export async function quickMessagesController() {
  await requireAccess()
  const { masterFiles } = await import('@fms/shared/master')
  return ok(masterFiles.quickMessages())
}

export async function operatorsController() {
  await requireAccess()
  const { operators } = await import('./master.repository')
  return ok(await operators())
}

export async function masterOverviewController() {
  await requireAccess('master')
  const repo = await import('./master.repository')
  const [units, operators, roads, geofences, codes] = await Promise.all([
    repo.unitsDetail(),
    repo.operatorsDetail(),
    repo.roadsDetail(),
    repo.geofencesDetail(),
    repo.delayCodes(),
  ])
  return ok({
    units,
    operators,
    roads,
    geofences: geofences.map((g) => ({ ...g, updatedAt: g.updatedAt.toISOString() })),
    delayCodes: codes,
  })
}
