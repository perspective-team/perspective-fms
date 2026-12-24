// Tes integrasi: butuh DB lokal yang sudah dimigrasi dan di-seed. Semua di dalam withRollback.
import { DEFAULT_SITE_TZ, siteTimeZone } from '@fms/domain'
import { activeSiteProfile } from '@fms/shared/config'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { dbReady, withRollback } from '../test-db'
import { activateSiteProfile, applySiteProfile, loadSiteProfileId, saveSiteProfile } from './site-profile'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

afterEach(() => {
  applySiteProfile('bka')
  vi.unstubAllEnvs()
})

describe('applySiteProfile', () => {
  it('memasang profil dan zona waktu site dari site.json profil', () => {
    applySiteProfile('wbn')
    expect(activeSiteProfile()).toBe('wbn')
    expect(siteTimeZone()).toBe('Asia/Jayapura')
    applySiteProfile('bka')
    expect(siteTimeZone()).toBe(DEFAULT_SITE_TZ)
  })
})

describe.skipIf(skip)('site_setting site_profile', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && make seed`, lalu ulangi tes ini.')
  })

  it('tidak ada baris = null (site di FMS_SITE), simpan lalu baca, env menang saat aktivasi', async () => {
    vi.stubEnv('FMS_SITE', 'mbma')
    vi.stubEnv('FMS_DB_PASSWORD', '') // password site di FMS_SITE, bukan bka
    const r = await withRollback(async (sql) => {
      await sql`DELETE FROM site_setting WHERE key = 'site_profile'`
      const none = await loadSiteProfileId(sql)
      const fallback = await activateSiteProfile(sql)
      await saveSiteProfile(sql, 'wbn', null) // seed menulis tanpa actor
      const saved = await loadSiteProfileId(sql)
      const fromDb = await activateSiteProfile(sql)
      const tz = siteTimeZone()
      const fromEnv = await activateSiteProfile(sql, 'bka')
      await sql`UPDATE site_setting SET value = '{"id":"xyz"}' WHERE key = 'site_profile'`
      const broken = await loadSiteProfileId(sql)
      return { none, fallback, saved, fromDb, tz, fromEnv, broken }
    })
    expect(r).toEqual({
      none: null,
      fallback: 'mbma',
      saved: 'wbn',
      fromDb: 'wbn',
      tz: 'Asia/Jayapura',
      fromEnv: 'bka',
      broken: null,
    })
  })

  it('tanda seed belum selesai tidak mengganggu pembacaan, dan hilang di simpan terakhir', async () => {
    const r = await withRollback(async (sql) => {
      const value = async () =>
        (await sql<{ value: unknown }[]>`SELECT value FROM site_setting WHERE key = 'site_profile'`)[0]?.value
      await saveSiteProfile(sql, 'wbn', null, true)
      const during = { value: await value(), id: await loadSiteProfileId(sql) }
      await saveSiteProfile(sql, 'wbn', null)
      return { during, after: await value() }
    })
    expect(r).toEqual({ during: { value: { id: 'wbn', seeding: true }, id: 'wbn' }, after: { id: 'wbn' } })
  })
})
