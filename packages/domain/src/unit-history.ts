/** Potongan status pada timeline riwayat unit. Waktu dalam epoch ms. */
export type StatusSpan<S extends string = string> = { status: S; from: number; to: number }

const DAY_MS = 86_400_000
/** Celah sekecil ini dianggap bersambung (pembulatan detik di log). */
const TOUCH_MS = 1_000

/**
 * Potong rentang status per hari lalu rapikan supaya terbaca di bar harian:
 * rentang sama status yang bersambung digabung, rentang lebih pendek dari `minMs` diserap ke tetangga.
 * `dayStarts` = awal tiap hari (00.00 WITA, epoch ms, urut naik), panjang hari 24 jam (WITA tanpa DST).
 * Total jam per status jangan dihitung dari hasil ini (sudah diratakan), pakai angka SQL.
 */
export function timelineByDay<S extends string>(
  spans: readonly StatusSpan<S>[],
  dayStarts: readonly number[],
  minMs: number,
): StatusSpan<S>[][] {
  const sorted = [...spans].sort((a, b) => a.from - b.from)
  return dayStarts.map((start) => {
    const end = start + DAY_MS
    const clipped = sorted
      .filter((s) => s.from < end && s.to > start)
      .map((s) => ({ status: s.status, from: Math.max(s.from, start), to: Math.min(s.to, end) }))
    return compactSpans(clipped, minMs)
  })
}

/** Gabung rentang bersambung yang sama status dan serap rentang pendek ke tetangganya. Input urut naik. */
export function compactSpans<S extends string>(
  spans: readonly StatusSpan<S>[],
  minMs: number,
): StatusSpan<S>[] {
  const out: StatusSpan<S>[] = []
  for (const s of spans) {
    if (s.to <= s.from) continue
    const last = out.at(-1)
    const touching = last != null && s.from - last.to <= TOUCH_MS
    if (last && touching && (last.status === s.status || s.to - s.from < minMs)) {
      last.to = Math.max(last.to, s.to)
      continue
    }
    // rentang pendek sebelumnya (biasanya yang pertama di hari itu) ikut ke rentang panjang berikutnya
    if (last && touching && last.to - last.from < minMs) {
      last.status = s.status
      last.to = Math.max(last.to, s.to)
      continue
    }
    out.push({ ...s })
  }
  // penyerapan bisa membuat dua tetangga jadi sama status
  return out.reduce<StatusSpan<S>[]>((acc, s) => {
    const last = acc.at(-1)
    if (last && last.status === s.status && s.from - last.to <= TOUCH_MS) last.to = s.to
    else acc.push(s)
    return acc
  }, [])
}
