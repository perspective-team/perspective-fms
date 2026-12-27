import { siteKey } from '@/lib/site-path'

/** localStorage per site: kunci lama tanpa site diabaikan, isinya bisa milik site lain. */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(siteKey(key))
  } catch {
    return null
  }
}

/** false = penyimpanan tidak tersedia atau penuh: isinya cuma berlaku sampai halaman ditutup. */
export function writeLocal(key: string, v: string | null): boolean {
  try {
    if (v === null) localStorage.removeItem(siteKey(key))
    else localStorage.setItem(siteKey(key), v)
    return true
  } catch {
    return false
  }
}

const DRAFTS = { p2h: 'fms.tablet.draft.p2h', hm: 'fms.tablet.draft.hm' } as const

/** Isian P2H atau HM akhir yang belum dikirim, cuma kalau milik sesi ini. Draf sesi lain dibuang. */
export function readDraft<T>(kind: keyof typeof DRAFTS, sessionId: number): T | null {
  const raw = readLocal(DRAFTS[kind])
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as { sessionId?: number; data?: T }
    if (d.sessionId === sessionId && d.data != null) return d.data
  } catch {
    // isi rusak: dibuang di bawah
  }
  writeLocal(DRAFTS[kind], null)
  return null
}

export function saveDraft(kind: keyof typeof DRAFTS, sessionId: number, data: unknown) {
  writeLocal(DRAFTS[kind], JSON.stringify({ sessionId, data }))
}

/** Sesudah terkirim atau sesi berakhir. */
export function clearDrafts() {
  for (const k of Object.values(DRAFTS)) writeLocal(k, null)
}
