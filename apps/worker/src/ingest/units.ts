/** Cari unit FMS pemilik titik GPS: site mana dan kode unitnya apa. */
import type { GpsPoint } from './mceasy'

export type UnitRef = { siteId: string; redisDb: number; unitId: string }
export type UnitEntry = UnitRef & { imei: string | null }

export type UnitIndex = { byImei: Map<string, UnitRef | null>; byCode: Map<string, UnitRef | null> }

/** null = dipakai lebih dari satu unit. Ditolak, bukan ditebak: salah tebak berarti posisi masuk ke unit atau site lain. */
export function buildIndex(units: UnitEntry[]): UnitIndex {
  const byImei = new Map<string, UnitRef | null>()
  const byCode = new Map<string, UnitRef | null>()
  for (const { imei, ...ref } of units) {
    const key = imei?.trim()
    if (key) byImei.set(key, byImei.has(key) ? null : ref)
    byCode.set(ref.unitId, byCode.has(ref.unitId) ? null : ref)
  }
  return { byImei, byCode }
}

/** GPS IMEI di Master Data dulu. Belum terdaftar: kode unit = nomor lambung atau plat nomor di McEasy. */
export function findUnit(index: UnitIndex, p: GpsPoint): UnitRef | 'unknown' | 'ambiguous' {
  const keys = [index.byImei.get(p.imei), ...p.codes.map((c) => index.byCode.get(c))]
  const hit = keys.find((r) => r !== undefined)
  return hit === undefined ? 'unknown' : (hit ?? 'ambiguous')
}
