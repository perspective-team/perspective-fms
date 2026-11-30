/**
 * Jadwal shift untuk simulator. Simulator tidak membaca jadwal dari DB: salinan JSON `KEYS.shiftSchedule`
 * ditulis worker (saat start dan saat berubah) dan web (setelah simpan/batal).
 */
import { type ShiftSchedule, scheduleFromWire } from '@fms/domain'
import {
  KEYS,
  type SiteProfileJob,
  shiftScheduleWireSchema,
  siteProfileJobBusy,
  siteProfileJobSchema,
} from '@fms/shared'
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

/**
 * Tunggu selama worker seed ulang untuk ganti profil site (`KEYS.siteProfileJob` antri/proses, belum macet).
 * Status rusak atau Redis gagal = tidak menunggu.
 */
export async function waitForSiteProfileSeed(
  redis: Pick<Redis, 'get'>,
  log: { info: (o: object, m: string) => void },
  pollMs = 2000,
): Promise<void> {
  let logged = false
  for (;;) {
    const raw = await redis.get(KEYS.siteProfileJob).catch(() => null)
    let job: SiteProfileJob | null = null
    try {
      const p = siteProfileJobSchema.safeParse(raw ? JSON.parse(raw) : null)
      job = p.success ? p.data : null
    } catch {}
    if (!siteProfileJobBusy(job, Date.now())) return
    if (!logged) log.info({ profile: job?.profile }, 'menunggu seed ganti profil site selesai')
    logged = true
    await new Promise((r) => setTimeout(r, pollMs))
  }
}
