import 'server-only'
import { applySiteProfile, loadShiftSchedule, loadSiteProfileId } from '@fms/db'
import { currentShiftSchedule, type ShiftSchedule, setShiftSchedule } from '@fms/domain'
import { KEYS } from '@fms/shared'
import { fallbackSiteProfile } from '@fms/shared/config'
import { db } from '@/server/db'
import { logger } from '@/server/logger'
import { redis } from '@/server/redis'

/** Redis tidak tersedia: jadwal shift dimuat ulang dari DB paling lama tiap 30 detik. */
export const SHIFT_FALLBACK_MS = 30_000
/** Batas tunggu baca versi di Redis (ioredis `maxRetriesPerRequest: null` bisa menggantung selamanya). */
const VERSION_TIMEOUT_MS = 300

/** `version: undefined` = dimuat saat Redis tidak tersedia. */
type Cache = { schedule: ShiftSchedule; version: string | null | undefined; loadedAt: number }

const g = globalThis as unknown as {
  __fmsShiftCache?: Cache | null
  __fmsShiftLoading?: Promise<ShiftSchedule> | null
}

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

function needsReload(cache: Cache | null | undefined, v: string | null | typeof UNAVAILABLE): boolean {
  if (!cache) return true
  if (v === UNAVAILABLE) return Date.now() - cache.loadedAt >= SHIFT_FALLBACK_MS
  return cache.version === undefined || cache.version !== v
}

/**
 * Pasang jadwal shift + profil site terbaru di proses web (`setShiftSchedule`, `applySiteProfile`) lewat cache
 * per proses. Tiap panggilan
 * mengecek versi di Redis (`KEYS.shiftScheduleVersion`, dinaikkan tiap simpan/batal/seed); DB cuma dibaca
 * kalau versinya berubah. Tidak pernah throw: DB gagal = jadwal yang sudah ada tetap dipakai.
 */
export async function syncShiftSchedule(): Promise<ShiftSchedule> {
  const v = await readVersion()
  const cache = g.__fmsShiftCache
  if (cache && !needsReload(cache, v)) {
    setShiftSchedule(cache.schedule)
    return cache.schedule
  }
  if (g.__fmsShiftLoading) return g.__fmsShiftLoading

  const loading = (async () => {
    try {
      // profil site (zona waktu site, data master/peta) dimuat bersama jadwal: jam shift ditafsirkan di zona
      // itu, dan seed (termasuk ganti profil) selalu menaikkan versi jadwal
      const [schedule, profile] = await Promise.all([loadShiftSchedule(db()), loadSiteProfileId(db())])
      applySiteProfile(profile ?? fallbackSiteProfile())
      g.__fmsShiftCache = { schedule, version: v === UNAVAILABLE ? undefined : v, loadedAt: Date.now() }
      setShiftSchedule(schedule)
      return schedule
    } catch (err) {
      logger.warn({ err }, 'jadwal shift gagal dimuat ulang, pakai jadwal lama')
      const fallback = cache?.schedule ?? currentShiftSchedule()
      setShiftSchedule(fallback)
      return fallback
    } finally {
      g.__fmsShiftLoading = null
    }
  })()
  g.__fmsShiftLoading = loading
  return loading
}

/** Buang cache jadwal proses ini (dipanggil setelah simpan/batal). */
export function invalidateShiftSchedule(): void {
  g.__fmsShiftCache = null
}
