/**
 * Khusus tes (setupFiles di vitest.config.ts): konteks site bawaan, lewat slot halaman yang dibaca `site-context.ts`.
 * Tidak mengimpor `site-context.ts`, supaya mock tiap tes tetap berlaku. Server sungguhan tidak punya site bawaan.
 */
import type { SiteCtx } from './site-context'

export const TEST_SITE: SiteCtx = { id: 'bka', name: 'Site Bukit Arang', redisDb: 15 }

const slot: { site: SiteCtx | null } = { site: TEST_SITE }
;(globalThis as { __fmsPageSite?: () => typeof slot }).__fmsPageSite = () => slot

/** Ganti site tes, null = tanpa konteks. */
export function setTestSite(site: SiteCtx | null): void {
  slot.site = site
}
