/**
 * Jadwal shift di proses worker: dimuat dari DB saat start dan saat `shift_schedule_changed`.
 * Worker juga menulis salinan JSON `KEYS.shiftSchedule` supaya simulator (tanpa DB) punya jadwal yang
 * sama, termasuk setelah Redis restart tanpa persistence.
 */
import { type Db, type DbTx, loadShiftSchedule } from '@fms/db'
import { type ShiftSchedule, scheduleToWire, setShiftSchedule } from '@fms/domain'
import { KEYS, type SiteChannels, simCommandSchema } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'

export async function loadScheduleIntoProcess(
  sql: Db | DbTx,
  redis: Pick<Redis, 'set' | 'publish'>,
  opts: { channels: SiteChannels; notifySim: boolean },
): Promise<ShiftSchedule> {
  const s = await loadShiftSchedule(sql)
  setShiftSchedule(s)
  await redis.set(KEYS.shiftSchedule, JSON.stringify(scheduleToWire(s)))
  if (opts.notifySim) {
    await redis.publish(
      opts.channels.simCommand,
      JSON.stringify(simCommandSchema.parse({ cmd: 'shift_schedule' })),
    )
  }
  return s
}
