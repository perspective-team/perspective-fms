import type { Redis } from '@fms/shared/redis'

export const PIN_WINDOW_S = 300

/**
 * Catat PIN salah. INCR + EXPIRE NX satu MULTI: counter tidak pernah tertinggal tanpa TTL (dulu crash di antara
 * dua perintah = terkunci selamanya). Begitu mencapai batas, kunci diperpanjang 5 menit dari sekarang.
 * Hasil: jumlah salah dalam jendela.
 */
export async function recordPinFail(r: Redis, key: string, max: number): Promise<number> {
  const res = await r.multi().incr(key).expire(key, PIN_WINDOW_S, 'NX').exec()
  const [err, n] = res?.[0] ?? [new Error('MULTI dibatalkan'), 0]
  if (err) throw err
  const count = Number(n)
  if (count >= max) await r.expire(key, PIN_WINDOW_S)
  return count
}
