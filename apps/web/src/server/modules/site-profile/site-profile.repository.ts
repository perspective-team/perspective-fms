import 'server-only'
import { loadSiteProfileId } from '@fms/db'
import type { SiteProfileId } from '@fms/shared'
import { fallbackSiteProfile } from '@fms/shared/config'
import { db } from '../../db'

/** Profil site yang tersimpan di DB (ditulis seed); tidak ada baris = site di FMS_SITE. */
export async function activeProfile(): Promise<SiteProfileId> {
  return (await loadSiteProfileId(db())) ?? fallbackSiteProfile()
}
