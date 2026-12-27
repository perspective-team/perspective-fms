import 'server-only'
import { KEYS } from '@fms/shared'
import { redis } from '../../redis'
import { readyRedis } from '../../redis-ready'

/** Satu shift: pilihan yang tidak dipakai tidak terbawa ke shift berikutnya. */
const TTL_S = 12 * 3600

/** Operator yang dipilih control room untuk unit ini dan belum login di tabletnya. */
export async function expectedOperator(unitId: string): Promise<string | null> {
  return (
    (await readyRedis()
      ?.get(KEYS.tabletExpected(unitId))
      .catch(() => null)) ?? null
  )
}

export async function setExpectedOperator(unitId: string, operatorId: string): Promise<void> {
  await redis().set(KEYS.tabletExpected(unitId), operatorId, 'EX', TTL_S)
}

export async function clearExpectedOperator(unitId: string): Promise<void> {
  await readyRedis()
    ?.del(KEYS.tabletExpected(unitId))
    .catch(() => 0)
}
