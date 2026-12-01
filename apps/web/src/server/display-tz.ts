import 'server-only'
import { loadSettings } from '@fms/db'
import { setDisplayTimeZone } from '@fms/domain'
import { db } from '@/server/db'
import { logger } from '@/server/logger'

const TTL_MS = 10_000

// globalThis: satu cache untuk semua bundel modul di proses web (RSC, SSR, route handler)
const g = globalThis as unknown as { __fmsDisplayTz?: { tz: string | null; at: number } }

/**
 * Zona waktu tampilan (Pengaturan > Umum) dipasang ke helper format proses ini. Dicache 10 detik, dibuang
 * saat Pengaturan disimpan. Tidak pernah throw: DB gagal = zona terakhir tetap dipakai. Kembalian `''` = tidak
 * ada pilihan, ikut zona site profil aktif (dipasang `syncShiftSchedule`, bisa selesai sesudah fungsi ini).
 */
export async function syncDisplayTimeZone(): Promise<string> {
  const c = g.__fmsDisplayTz
  if (!c || Date.now() - c.at >= TTL_MS) {
    let tz = c?.tz ?? null
    try {
      tz = (await loadSettings(db())).display.timezone ?? null
    } catch (err) {
      logger.warn({ err }, 'zona waktu tampilan gagal dimuat, pakai yang lama')
    }
    g.__fmsDisplayTz = { tz, at: Date.now() }
  }
  const tz = g.__fmsDisplayTz?.tz ?? ''
  setDisplayTimeZone(tz) // '' = ikut zona site
  return tz
}

export function invalidateDisplayTimeZone(): void {
  g.__fmsDisplayTz = undefined
}
