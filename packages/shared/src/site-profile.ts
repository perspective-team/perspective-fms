/**
 * Profil site: set data master + peta yang dipakai seed, worker, simulator, dan web.
 * `bka` = Site Bukit Arang (batubara, fiktif, default), `wbn` = nikel WBN (data asli klien), `mbma` = site MBMA
 * (sementara data dummy bka, peta klien menyusul). Profil aktif disimpan di `site_setting` key `site_profile`
 * ({ id }); tidak ada baris = site di `FMS_SITE` (`fallbackSiteProfile`). Tiap site punya schema sendiri di database `fms_app` (`make site-add`), jadi pindah
 * site tidak menghapus data site lain.
 * Isomorfik (tanpa IO). Path file dan profil aktif proses ada di `./config` (server).
 */
import { z } from 'zod'

export const SITE_PROFILES = ['bka', 'wbn', 'mbma'] as const
export type SiteProfileId = (typeof SITE_PROFILES)[number]
export const DEFAULT_SITE_PROFILE: SiteProfileId = 'bka'

/**
 * Folder data per profil. File yang tidak ada di folder profil diambil dari folder `bka`
 * (mis. `users.json`, `delay-codes.json`, dan peta wbn sampai Fase 4 membuat `data/profiles/wbn/site/`).
 */
export const SITE_PROFILE_DIRS: Record<SiteProfileId, { master: string; site: string }> = {
  bka: { master: 'data/master', site: 'data/site' },
  wbn: { master: 'data/profiles/wbn', site: 'data/profiles/wbn/site' },
  mbma: { master: 'data/profiles/mbma', site: 'data/profiles/mbma/site' },
}

export const siteProfileIdSchema = z.enum(SITE_PROFILES)
/** Isi `site_setting.value` untuk key `site_profile`. */
export const siteProfileSettingSchema = z.object({ id: siteProfileIdSchema })

/**
 * Profil yang dipakai: env `SITE_PROFILE` (seed/CLI) menang, lalu nilai DB, lalu `bka`.
 * Env yang diisi tapi salah dilempar (jangan diam-diam seed profil lain). Nilai DB rusak = null dari pemanggil.
 */
export function resolveSiteProfileId(
  env: string | undefined,
  fromDb: SiteProfileId | null | undefined,
): SiteProfileId {
  const e = env?.trim()
  if (e) {
    const p = siteProfileIdSchema.safeParse(e)
    if (!p.success)
      throw new Error(`SITE_PROFILE "${e}" tidak dikenal. Pilihan: ${SITE_PROFILES.join(', ')}.`)
    return p.data
  }
  return fromDb ?? DEFAULT_SITE_PROFILE
}
