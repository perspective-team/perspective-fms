/**
 * Profil site aktif (site_setting key `site_profile`, docs: packages/shared/src/site-profile.ts).
 * `applySiteProfile` memasang profil + zona waktu site di proses ini; dipanggil seed, worker, simulator.
 * Web tidak memakainya: profil dan zona per request (`apps/web/src/server/site-context.ts`).
 */
import { setSiteTimeZone } from '@fms/domain'
import { resolveSiteProfileId, type SiteProfileId, siteProfileSettingSchema } from '@fms/shared'
import { fallbackSiteProfile, loadSiteConfig, setActiveSiteProfile } from '@fms/shared/config'
import type { Db, DbTx } from '../client'

/** Profil di DB, null kalau tidak ada baris atau isinya rusak (pemanggil pakai `fallbackSiteProfile`). */
export async function loadSiteProfileId(sql: Db | DbTx): Promise<SiteProfileId | null> {
  const [r] = await sql<{ value: unknown }[]>`SELECT value FROM site_setting WHERE key = 'site_profile'`
  const p = siteProfileSettingSchema.safeParse(r?.value)
  return p.success ? p.data.id : null
}

/** `seeding`: seed belum selesai. `scripts/site-db.sh` membaca tanda ini, dan simpan tanpa tanda menghapusnya. */
export async function saveSiteProfile(
  sql: Db | DbTx,
  id: SiteProfileId,
  actor: string | null,
  seeding = false,
): Promise<void> {
  await sql`
    INSERT INTO site_setting (key, value, updated_by, updated_at)
    VALUES ('site_profile', ${sql.json(seeding ? { id, seeding } : { id })}, ${actor}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`
}

/** Pasang profil di proses ini: path data master/peta dan zona waktu site (`site.json > site.timezone`). */
export function applySiteProfile(id: SiteProfileId): void {
  setActiveSiteProfile(id)
  setSiteTimeZone(loadSiteConfig(id).site.timezone)
}

/**
 * Baca profil (`env` menang kalau diisi, lalu DB, lalu site di `FMS_SITE`), pasang, kembalikan id.
 * Seed dan worker mengoper site di `FMS_SITE`, jadi isi DB tidak bisa mengganti profilnya.
 */
export async function activateSiteProfile(sql: Db | DbTx, env?: string): Promise<SiteProfileId> {
  const id = resolveSiteProfileId(env, (await loadSiteProfileId(sql)) ?? fallbackSiteProfile())
  applySiteProfile(id)
  return id
}
