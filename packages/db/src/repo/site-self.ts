/** Cek saat start: pasangan `FMS_SITE` + `FMS_REDIS_DB` harus sama dengan `core.site`. */
import type { Db } from '../client'

/** Pasangan site dan nomor Redis terbukti salah, atau tidak bisa dibuktikan karena database belum dimigrasi. */
export class SiteRedisError extends Error {}

/**
 * Dipanggil sebelum baca/tulis Redis pertama. Nomor milik site lain berarti dua worker berbagi satu consumer group:
 * telemetri site lain di-ACK dan hilang diam-diam. `sql` = koneksi akun site itu sendiri, bukan core.
 */
export async function checkSiteRedis(sql: Db, site: { id: string; redisDb: number }): Promise<void> {
  const rows = await sql<{ redisDb: number }[]>`SELECT redis_db FROM site_self`.catch((err) => {
    if (err.code === '42P01') return [] // view belum ada
    throw err
  })
  const own = rows[0]?.redisDb
  if (own === undefined)
    throw new SiteRedisError(
      `Nomor Redis site ${site.id} tidak ada di database (belum dimigrasi atau belum terdaftar). Jalankan make migrate.`,
    )
  if (own !== site.redisDb)
    throw new SiteRedisError(
      `FMS_REDIS_DB=${site.redisDb} salah: nomor Redis site ${site.id} di database ${own}. Jalankan lewat make site-up SITE=${site.id} atau make dev.`,
    )
}
