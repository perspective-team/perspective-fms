/**
 * Keputusan P2H dari kode bahaya template (Fase 7 rencana nikel). Arti kode beda per form: rev 003 AA = stop,
 * form 2017 A = stop. Karena itu aksi selalu dibaca dari `danger_codes` template, bukan dari huruf kodenya.
 */
export type P2hAction = 'stop' | 'fix_24h' | 'fix_shift' | 'fix_weekly'
export type P2hDangerCodes = Partial<Record<string, { action: P2hAction; label: string }>>

/** Aksi satu kode bahaya. Kode yang tidak ada di template dianggap stop: lebih aman menahan unit. */
export function p2hAction(codes: P2hDangerCodes, code: string): P2hAction {
  return codes[code]?.action ?? 'stop'
}

/**
 * Poin X (rusak) dibagi dua: `stop` = unit tidak boleh jalan (P2H tidak lolos, breakdown otomatis);
 * `warn` = boleh jalan, perbaiki sesuai tenggat kodenya (1 x 24 jam, 1 shift, mingguan).
 */
export function p2hFindings(
  items: readonly { key: string; dangerCode: string }[],
  answers: Readonly<Record<string, boolean>>,
  codes: P2hDangerCodes,
): { stop: string[]; warn: string[] } {
  const stop: string[] = []
  const warn: string[] = []
  for (const i of items) {
    if (answers[i.key] !== false) continue
    if (p2hAction(codes, i.dangerCode) === 'stop') stop.push(i.key)
    else warn.push(i.key)
  }
  return { stop, warn }
}

/**
 * Jawaban cocok dengan template: semua poin dijawab, tidak ada kunci asing. Mengembalikan kunci yang kurang
 * dan yang tidak dikenal (dua-duanya kosong = valid).
 */
export function p2hAnswerGaps(
  itemKeys: readonly string[],
  answers: Readonly<Record<string, boolean>>,
): { missing: string[]; unknown: string[] } {
  const known = new Set(itemKeys)
  return {
    missing: itemKeys.filter((k) => typeof answers[k] !== 'boolean'),
    unknown: Object.keys(answers).filter((k) => !known.has(k)),
  }
}
