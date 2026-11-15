import 'server-only'
import { logger } from './logger'

/**
 * Kerja sesudah commit (kabari worker, simulator, browser). Data sudah tersimpan, jadi gagal atau Redis mati tidak
 * boleh menahan respon (admin lalu simpan ulang dan datanya dobel): tunggu paling lama `ms`, lalu cukup dicatat.
 * Perintah yang masih antri di ioredis tetap terkirim begitu Redis tersambung lagi.
 */
export async function afterCommit(what: string, fn: () => Promise<unknown>, ms = 1_000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`lewat ${ms} ms`)), ms)
  })
  await Promise.race([Promise.resolve().then(fn), timeout])
    .catch((err) => logger.warn({ err }, `${what} gagal, data sudah tersimpan`))
    .finally(() => clearTimeout(timer))
}
