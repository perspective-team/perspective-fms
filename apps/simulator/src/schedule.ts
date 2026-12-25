/**
 * Jadwal shift untuk simulator. Simulator tidak membaca jadwal dari DB: salinan JSON `KEYS.shiftSchedule`
 * ditulis worker (saat start dan saat berubah) dan web (setelah simpan/batal).
 */
import { type ShiftSchedule, scheduleFromWire } from '@fms/domain'
import { KEYS, shiftScheduleWireSchema } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'

function parse(raw: string): ShiftSchedule | null {
  try {
    const p = shiftScheduleWireSchema.safeParse(JSON.parse(raw))
    return p.success ? scheduleFromWire(p.data) : null
  } catch {
    return null
  }
}

/**
 * Baca jadwal dari Redis. Key kosong diulang tiap `pollMs` sampai `waitMs` (worker menulisnya saat start,
 * bisa bersamaan dengan simulator). Tetap kosong atau rusak = null, tidak pernah throw.
 */
export async function readSimSchedule(
  redis: Pick<Redis, 'get'>,
  opts: { waitMs: number; pollMs: number },
): Promise<ShiftSchedule | null> {
  const until = Date.now() + opts.waitMs
  for (;;) {
    const raw = await redis.get(KEYS.shiftSchedule).catch(() => null)
    if (raw) return parse(raw)
    if (Date.now() + opts.pollMs > until) return null
    await new Promise((r) => setTimeout(r, opts.pollMs))
  }
}
