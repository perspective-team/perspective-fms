/**
 * Form bugar selamat (fit to work) di tablet, setelah P2H lolos dan sebelum Mulai kerja (feedback D-1).
 * Tiap pertanyaan dijawab Ya/Tidak. `riskyWhen` = jawaban yang berisiko, `risk` = potongan judul alert.
 * Dipakai layar tablet (label, lewat `localized`), server (validasi, alert), dan laci Kehadiran.
 */
export const FIT_QUESTIONS = [
  {
    key: 'slept6h',
    label: 'Apakah anda tidur 6 jam atau lebih?',
    riskyWhen: false,
    risk: 'tidur kurang dari 6 jam',
  },
  { key: 'medication', label: 'Apakah anda sedang minum obat?', riskyWhen: true, risk: 'sedang minum obat' },
  {
    key: 'problem',
    label: 'Apakah anda sedang ada permasalahan?',
    riskyWhen: true,
    risk: 'sedang ada masalah',
  },
  { key: 'ready', label: 'Apakah anda siap bekerja?', riskyWhen: false, risk: 'belum siap bekerja' },
] as const

export type FitKey = (typeof FIT_QUESTIONS)[number]['key']
export type FitAnswers = Record<FitKey, boolean>

/** Kunci pertanyaan yang dijawab berisiko, urut form. Kosong = fit. */
export function fitRisks(a: FitAnswers): FitKey[] {
  return FIT_QUESTIONS.filter((q) => a[q.key] === q.riskyWhen).map((q) => q.key)
}

const RISK = new Map<string, string>(FIT_QUESTIONS.map((q) => [q.key, q.risk]))

/** "DT-103: operator belum fit (tidur kurang dari 6 jam, sedang minum obat)". Disimpan Indonesia (data alert). */
export function fitAlertTitle(unitId: string, risks: readonly string[]): string {
  return `${unitId}: operator belum fit (${risks.map((k) => RISK.get(k) ?? k).join(', ')})`
}

/** Label risiko untuk tampilan (diterjemahkan pemanggil lewat `tr`). */
export function fitRiskLabel(key: string): string {
  return RISK.get(key) ?? key
}
