// Counter PIN salah di Redis sungguhan (REDIS_URL dari .env, `make check`). Tanpa REDIS_URL: dilewati.
import { createRedis, type Redis } from '@fms/shared/redis'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PIN_WINDOW_S, recordPinFail } from './pin-lock'

const KEY = `test:pinfail:${process.pid}`

describe.skipIf(!process.env.REDIS_URL)('recordPinFail (Redis sungguhan)', () => {
  let r: Redis
  beforeAll(() => {
    r = createRedis('test-pin')
  })
  afterAll(async () => {
    await r.del(KEY)
    await r.quit()
  })
  beforeEach(async () => {
    await r.del(KEY)
  })

  it('percobaan pertama: counter 1 dengan TTL jendela', async () => {
    expect(await recordPinFail(r, KEY, 5)).toBe(1)
    const ttl = await r.ttl(KEY)
    expect(ttl).toBeGreaterThan(PIN_WINDOW_S - 5)
    expect(ttl).toBeLessThanOrEqual(PIN_WINDOW_S)
  })

  it('counter lama tanpa TTL (crash di antara INCR dan EXPIRE) dapat TTL, tidak terkunci selamanya', async () => {
    await r.set(KEY, '3')
    expect(await r.ttl(KEY)).toBe(-1)
    expect(await recordPinFail(r, KEY, 5)).toBe(4)
    expect(await r.ttl(KEY)).toBeGreaterThan(0)
  })

  it('di tengah jendela TTL tidak diperpanjang; mencapai batas: kunci 5 menit dari sekarang', async () => {
    await recordPinFail(r, KEY, 3)
    await r.expire(KEY, 100)
    await recordPinFail(r, KEY, 3)
    expect(await r.ttl(KEY)).toBeLessThanOrEqual(100)
    expect(await recordPinFail(r, KEY, 3)).toBe(3)
    expect(await r.ttl(KEY)).toBeGreaterThan(PIN_WINDOW_S - 5)
  })
})
