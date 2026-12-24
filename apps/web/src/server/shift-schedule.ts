import 'server-only'
import { loadShiftSchedule } from '@fms/db'
import { INITIAL_SCHEDULE, type ShiftSchedule, setShiftScheduleResolver } from '@fms/domain'
import { KEYS } from '@fms/shared'
import { db } from '@/server/db'
import { logger } from '@/server/logger'
import { redis } from '@/server/redis'
import { perSite } from '@/server/site-context'

/** Redis tidak tersedia: jadwal shift dimuat ulang dari DB paling lama tiap 30 detik. */
export const SHIFT_FALLBACK_MS = 30_000
/** Batas tunggu baca versi di Redis (ioredis `maxRetriesPerRequest: null` bisa menggantung selamanya). */
const VERSION_TIMEOUT_MS = 300

/** `version: undefined` = dimuat saat Redis tidak tersedia. */
type Cache = { schedule: ShiftSchedule; version: string | null | undefined; loadedAt: number }

type Slot = { active: ShiftSchedule; cache: Cache | null; loading: Promise<ShiftSchedule> | null }

const slotOf = perSite<Slot>('shift', () => ({ active: INITIAL_SCHEDULE, cache: null, loading: null }))
setShiftScheduleResolver(() => slotOf().active)

const UNAVAILABLE = Symbol('unavailable')

/** Versi jadwal di Redis, atau UNAVAILABLE kalau Redis belum siap, error, atau lambat. */
async function readVersion(): Promise<string | null | typeof UNAVAILABLE> {
  try {
    const r = redis()
    if (r.status !== 'ready') return UNAVAILABLE
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<typeof UNAVAILABLE>((resolve) => {
      timer = setTimeout(() => resolve(UNAVAILABLE), VERSION_TIMEOUT_MS)
    })
    try {
      return await Promise.race([r.get(KEYS.shiftScheduleVersion), timeout])
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return UNAVAILABLE
  }
}

function needsReload(cache: Cache | null, v: string | null | typeof UNAVAILABLE): boolean {
  if (!cache) return true
  if (v === UNAVAILABLE) return Date.now() - cache.loadedAt >= SHIFT_FALLBACK_MS
  return cache.version === undefined || cache.version !== v
}

/**
 * Pasang jadwal shift terbaru untuk site request ini lewat cache per site. Tiap panggilan mengecek versi di Redis
 * (`KEYS.shiftScheduleVersion`, dinaikkan tiap simpan/batal/seed); DB cuma dibaca kalau versinya berubah.
 * Tidak pernah throw karena DB: DB gagal = jadwal yang sudah ada tetap dipakai.
 */
export async function syncShiftSchedule(): Promise<ShiftSchedule> {
  const slot = slotOf()
  const v = await readVersion()
  const cache = slot.cache
  if (cache && !needsReload(cache, v)) {
    slot.active = cache.schedule
    return cache.schedule
  }
  if (slot.loading) return slot.loading

  const loading = (async () => {
    try {
      const schedule = await loadShiftSchedule(db())
      slot.cache = { schedule, version: v === UNAVAILABLE ? undefined : v, loadedAt: Date.now() }
      slot.active = schedule
      return schedule
    } catch (err) {
      logger.warn({ err }, 'jadwal shift gagal dimuat ulang, pakai jadwal lama')
      if (cache) slot.active = cache.schedule
      return slot.active
    } finally {
      slot.loading = null
    }
  })()
  slot.loading = loading
  return loading
}

/** Pasang jadwal yang baru disimpan untuk site ini, tanpa menunggu `syncShiftSchedule` berikutnya. */
export function setSiteSchedule(s: ShiftSchedule): void {
  slotOf().active = s
}

/** Buang cache jadwal site ini (dipanggil setelah simpan/batal). */
export function invalidateShiftSchedule(): void {
  slotOf().cache = null
}
