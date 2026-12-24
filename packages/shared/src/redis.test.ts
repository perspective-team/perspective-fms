import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRedis } from './redis'

afterEach(() => vi.unstubAllEnvs())

describe('createRedis', () => {
  it.each(['redis://localhost:6380', 'redis://localhost:6380/', 'redis://:rahasia@localhost:6380?family=4'])(
    'db dari opsi dipakai: %s',
    (url) => {
      vi.stubEnv('REDIS_URL', url)
      expect(createRedis('t', { db: 3, lazyConnect: true }).options.db).toBe(3)
    },
  )

  // db: 3 sengaja sama dengan sebagian alamat: nomor di alamat ditolak walau kebetulan cocok
  it.each(['/0', '/3', '/3/', '//3', '/abc', '?db=4', '/?db=0', '/?db=', '/?%64b=3', '/-1', '?db=-1'])(
    'REDIS_URL yang memuat nomor database ditolak tanpa membocorkan password: %s',
    (suffix) => {
      vi.stubEnv('REDIS_URL', `redis://:rahasia@localhost:6380${suffix}`)
      const make = () => createRedis('t', { db: 3, lazyConnect: true })
      expect(make).toThrow(/REDIS_URL/)
      expect(make).not.toThrow(/rahasia/)
    },
  )
})
