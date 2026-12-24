import 'server-only'
import { loadSiteProfileId } from '@fms/db'
import type { SiteProfileId } from '@fms/shared'
import { activeSiteProfile } from '@fms/shared/config'
import { db } from '../../db'

/** Profil site yang tersimpan di DB (ditulis seed); tidak ada baris = site request ini. */
export async function activeProfile(): Promise<SiteProfileId> {
  return (await loadSiteProfileId(db())) ?? activeSiteProfile()
}
