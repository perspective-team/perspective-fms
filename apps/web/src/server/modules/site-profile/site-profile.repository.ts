import 'server-only'
import { loadSiteProfileId } from '@fms/db'
import { DEFAULT_SITE_PROFILE, type SiteProfileId } from '@fms/shared'
import { db } from '../../db'

/** Profil site yang tersimpan di DB (ditulis seed); tidak ada baris = bka. */
export async function activeProfile(): Promise<SiteProfileId> {
  return (await loadSiteProfileId(db())) ?? DEFAULT_SITE_PROFILE
}
