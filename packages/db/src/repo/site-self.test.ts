// Tes integrasi: butuh DB lokal yang sudah dimigrasi (view `site_self` dari infra/db/site-link.sql).
import { beforeAll, describe, expect, it } from 'vitest'
import { dbReady, withCoreRollback, withRollback } from '../test-db'
import { checkSiteRedis, SiteRedisError } from './site-self'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

describe.skipIf(skip)('checkSiteRedis (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && pnpm seed`, lalu ulangi tes ini.')
  })

  it('nomor cocok diterima, nomor lain ditolak dengan kedua nomor dan perintahnya', async () => {
    await withRollback(async (sql) => {
      const [own] = await sql<{ redisDb: number }[]>`SELECT redis_db FROM site_self`
      const redisDb = own?.redisDb ?? -1
      await checkSiteRedis(sql, { id: 'bka', redisDb })
      const wrong = checkSiteRedis(sql, { id: 'bka', redisDb: 99 })
      await expect(wrong).rejects.toThrow(SiteRedisError)
      await expect(wrong).rejects.toThrow(
        new RegExp(`FMS_REDIS_DB=99.* ${redisDb}\\b.*make site-up SITE=bka`),
      )
    })
  })

  it('site tidak terdaftar atau view belum ada: ditolak, menunjuk make migrate', async () => {
    await withRollback(async (sql) => {
      // pg_temp dicari lebih dulu daripada search_path
      await sql`CREATE TEMP VIEW site_self AS SELECT 'bka' AS id, 1 AS redis_db WHERE false`
      await expect(checkSiteRedis(sql, { id: 'bka', redisDb: 1 })).rejects.toThrow(/make migrate/)
    })
    await withRollback(async (sql) => {
      await sql`SET LOCAL search_path = public`
      const missing = checkSiteRedis(sql, { id: 'bka', redisDb: 1 })
      await expect(missing).rejects.toThrow(SiteRedisError)
      await expect(missing).rejects.toThrow(/make migrate/)
    })
  })

  it('view cuma berisi site itu sendiri, dan core.site tetap tertutup untuk akun site', async () => {
    await withCoreRollback(async (sql) => {
      await sql`INSERT INTO core.site (id, name, redis_db, sort) VALUES ('zzuji', 'Uji', 14, 99)`
      expect((await sql<{ id: string }[]>`SELECT id FROM bka.site_self`).map((r) => r.id)).toEqual(['bka'])
      const [v] = await sql<{ opts: string[] }[]>`
        SELECT reloptions AS opts FROM pg_class WHERE oid = 'bka.site_self'::regclass`
      expect(v?.opts).toEqual(['security_barrier=true'])
    })
    await withRollback(async (sql) => {
      await expect(sql`SELECT id FROM core.site`).rejects.toThrow(/permission denied/)
    })
  })
})
