/**
 * Cuaca site: jam hujan per shift, EWH, dan produktivitas. Lihat docs/03-domain-mining.md bagian 3.
 * Jam hujan berasal dari input dispatcher (Hujan/Cerah di topbar), tersimpan di weather_log.
 */

export const isRain = (condition: string) => condition.startsWith('hujan')

export type WeatherSpan = { startedAt: Date; endedAt: Date | null; condition: string }

/** Detik hujan di dalam [from, to). Catatan yang belum ditutup dihitung sampai `to`. */
export function rainSeconds(spans: readonly WeatherSpan[], from: Date, to: Date): number {
  let ms = 0
  for (const s of spans) {
    if (!isRain(s.condition)) continue
    const a = Math.max(s.startedAt.getTime(), from.getTime())
    const b = Math.min((s.endedAt ?? to).getTime(), to.getTime())
    if (b > a) ms += b - a
  }
  return ms / 1000
}

/** EWH (Effective Working Hours) fleet: jam shift berjalan dikurangi jam hujan, dalam jam. */
export function effectiveWorkingHours(elapsedS: number, rainS: number): number {
  return Math.max(0, elapsedS - rainS) / 3600
}

/** Produktivitas per jam terhadap EWH. Minimal 0,1 jam supaya awal shift atau hujan seharian tidak meledak. */
export function productivityPerHour(volume: number, ewhH: number): number {
  return volume / Math.max(0.1, ewhH)
}
