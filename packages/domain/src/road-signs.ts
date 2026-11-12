/**
 * Rambu batas speed di ruas jalan. Rambu berlaku dari titiknya sampai ujung ruas, searah
 * `direction` (forward = from_node ke to_node). Rambu berikutnya yang dilewati di ruas yang sama
 * menang. Tidak menyeberang simpang. Lihat docs/03-domain-mining.md (batas overspeed).
 */
export type SignDirection = 'forward' | 'reverse' | 'both'

export type SpeedSign = {
  id: string
  segmentId: string
  offsetM: number
  direction: SignDirection
  kmh: number
}

/** Rambu speed yang berlaku di posisi `offsetM` (dari from_node) ruas `segmentId`, arah `dir`. */
export function signLimit(
  signs: readonly SpeedSign[],
  segmentId: string,
  offsetM: number,
  dir: 'forward' | 'reverse',
): SpeedSign | null {
  let best: SpeedSign | null = null
  for (const s of signs) {
    if (s.segmentId !== segmentId || (s.direction !== dir && s.direction !== 'both')) continue
    if (dir === 'forward') {
      if (s.offsetM <= offsetM && (!best || s.offsetM > best.offsetM)) best = s
    } else if (s.offsetM >= offsetM && (!best || s.offsetM < best.offsetM)) best = s
  }
  return best
}

/** Kelompokkan rambu per ruas (lookup cepat di loop panas). */
export function signsBySegment(signs: readonly SpeedSign[]): Map<string, SpeedSign[]> {
  const m = new Map<string, SpeedSign[]>()
  for (const s of signs) {
    const list = m.get(s.segmentId)
    if (list) list.push(s)
    else m.set(s.segmentId, [s])
  }
  return m
}
