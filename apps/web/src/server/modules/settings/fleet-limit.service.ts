import 'server-only'
import { loadFleetLimit } from '@fms/db'
import type { FleetLimit } from '@fms/shared'
import { afterCommit } from '../../after-commit'
import { db } from '../../db'
import { publishUi } from '../../ops'
import * as repo from './settings.repository'

export async function get(): Promise<FleetLimit> {
  return { maxTrucks: await loadFleetLimit(db()) }
}

export async function save(maxTrucks: number, actor: string): Promise<FleetLimit> {
  await db().begin(async (tx) => {
    await repo.lockFleetLimitSetting(tx)
    const from = await loadFleetLimit(tx)
    if (from === maxTrucks) return
    await repo.save(tx, 'fleet_limit', { maxTrucks }, actor)
    await repo.auditFleetLimit(tx, actor, { from, to: maxTrucks })
  })
  // papan Dispatch dan Setting fleet yang sedang terbuka mengambil batas baru
  await afterCommit('kabar batas hauler', () => publishUi({ type: 'site_changed', data: { kind: 'fleets' } }))
  return { maxTrucks }
}
