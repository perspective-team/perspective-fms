/**
 * Cuaca site: jam hujan per shift, jam kerja tanpa hujan, dan produktivitas. Lihat docs/03-domain-mining.md bagian 3.
 * Jam hujan berasal dari input dispatcher (Hujan/Cerah di topbar), tersimpan di weather_log.
 */

export const isRain = (condition: string) => condition.startsWith('hujan')

export type WeatherSpan = { startedAt: Date; endedAt: Date | null; condition: string }

/** Potongan hujan di dalam [from, to), urut waktu. Catatan yang belum ditutup dihitung sampai `to`. */
export function rainWindows(spans: readonly WeatherSpan[], from: Date, to: Date): { from: Date; to: Date }[] {
  const out: { from: Date; to: Date }[] = []
  for (const s of spans) {
    if (!isRain(s.condition)) continue
    const a = Math.max(s.startedAt.getTime(), from.getTime())
    const b = Math.min((s.endedAt ?? to).getTime(), to.getTime())
    if (b > a) out.push({ from: new Date(a), to: new Date(b) })
  }
  return out.sort((x, y) => x.from.getTime() - y.from.getTime())
}

/** Detik hujan di dalam [from, to). Catatan yang belum ditutup dihitung sampai `to`. */
export function rainSeconds(spans: readonly WeatherSpan[], from: Date, to: Date): number {
  return rainWindows(spans, from, to).reduce((a, w) => a + (w.to.getTime() - w.from.getTime()) / 1000, 0)
}

/** Jam kerja tanpa hujan fleet: jam shift berjalan dikurangi jam hujan, dalam jam. Bukan EWH model waktu. */
export function effectiveWorkingHours(elapsedS: number, rainS: number): number {
  return Math.max(0, elapsedS - rainS) / 3600
}

/** Produktivitas per jam terhadap jam kerja tanpa hujan. Minimal 0,1 jam supaya awal shift atau hujan seharian tidak meledak. */
export function prodPerWorkHour(volume: number, workH: number): number {
  return volume / Math.max(0.1, workH)
}
