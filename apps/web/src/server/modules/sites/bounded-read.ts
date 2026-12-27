import 'server-only'
import { logger } from '../../logger'
import { currentSite, perSite } from '../../site-context'

/** Batas tunggu bacaan satu site: perintah ioredis mengantre selamanya selama Redis putus. */
export const SITE_TIMEOUT_MS = 1_500

type Slot = { read: Promise<unknown> | null; logged: boolean }
const slotOf = (name: string) => perSite(`read:${name}`, (): Slot => ({ read: null, logged: false }))()

/**
 * Bacaan site ini dengan batas waktu. Bacaan yang belum dijawab dipakai bersama per `name`: selama Redis atau
 * database satu site menggantung, muat ulang tidak menambah antrean.
 */
export async function boundedRead<T>(name: string, read: () => Promise<T>): Promise<T> {
  const slot = slotOf(name)
  if (!slot.read) {
    slot.logged = false
    slot.read = read().finally(() => {
      slot.read = null
    })
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`lewat ${SITE_TIMEOUT_MS} ms`)), SITE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([slot.read as Promise<T>, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** Sekali per bacaan: tiap tab memuat ulang berkala selama satu site menggantung. */
export function logOnce(name: string, err: unknown): void {
  const slot = slotOf(name)
  if (slot.logged) return
  slot.logged = true
  logger.warn({ err, site: currentSite().id, read: name }, 'data site gagal dibaca')
}
