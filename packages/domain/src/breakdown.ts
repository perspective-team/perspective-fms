/** Tahap breakdown (urut). */
export type BreakdownStage = 'reported' | 'acknowledged' | 'mechanic_dispatched' | 'in_repair' | 'resolved'

/** Kategori "Lainnya": laporan tablet (teks bebas) masuk dengan kode ini sampai dikategorikan control room. */
export const BREAKDOWN_UNCATEGORIZED = 'B09'

/**
 * Daftar mekanik yang bisa ditugaskan ke breakdown (satu sumber untuk papan Breakdown dan Alert Center).
 * `id` disimpan di breakdown.assigned_to; id berpola LV-nn ikut digerakkan simulator ke lokasi.
 */
export const MECHANIC_ASSIGNEES = [
  { id: 'LV-02', label: 'LV-02 Mekanik' },
  { id: 'Tim Workshop', label: 'Tim Workshop' },
] as const

export const isMechanicAssignee = (id: string) => MECHANIC_ASSIGNEES.some((a) => a.id === id)

/**
 * Kapan dispatcher boleh menugaskan mekanik: setelah laporan diterima ('assign'), dan boleh mengganti mekanik
 * selama mekanik masih di jalan ('reassign'). Setelah perbaikan mulai, mekanik yang di lokasi tidak diganti dari
 * control room.
 */
export function mechanicAssignMode(status: BreakdownStage): 'assign' | 'reassign' | null {
  if (status === 'acknowledged') return 'assign'
  if (status === 'mechanic_dispatched') return 'reassign'
  return null
}

// Kata kunci per kategori (kode master data/master/breakdown-categories.json). Bobot 2 = kuat, 1 = lemah
// (mis. "bocor" bisa ban atau selang hidrolik, jadi kalah dari kata yang lebih spesifik).
const KEYWORDS: { code: string; words: string[]; weak?: string[] }[] = [
  { code: 'B01', words: ['ban', 'tire', 'tyre', 'velg', 'pelek'], weak: ['bocor', 'kempes', 'pecah'] },
  {
    code: 'B02',
    words: ['mesin', 'engine', 'overheat', 'over heat', 'radiator', 'coolant', 'turbo', 'knocking'],
    weak: ['asap', 'mogok', 'suhu', 'panas', 'oli'],
  },
  { code: 'B03', words: ['hidrolik', 'hidraulik', 'hydraulic', 'hose', 'selang', 'silinder', 'cylinder'] },
  {
    code: 'B04',
    words: [
      'listrik',
      'kelistrikan',
      'aki',
      'accu',
      'baterai',
      'battery',
      'sekring',
      'fuse',
      'kabel',
      'korslet',
      'korsleting',
      'konslet',
      'alternator',
      'dinamo',
      'starter',
    ],
    weak: ['lampu'],
  },
  {
    code: 'B05',
    words: [
      'transmisi',
      'transmission',
      'gearbox',
      'persneling',
      'kopling',
      'clutch',
      'gardan',
      'differential',
      'axle',
      'final drive',
      'powertrain',
      'torque converter',
    ],
    weak: ['gigi', 'gir'],
  },
  { code: 'B06', words: ['rem', 'ngerem', 'pengereman', 'brake', 'blong'] },
  { code: 'B07', words: ['undercarriage', 'track', 'sprocket', 'idler', 'roller', 'rantai'] },
  {
    code: 'B08',
    words: [
      'tabrak',
      'tabrakan',
      'nabrak',
      'menabrak',
      'terguling',
      'guling',
      'amblas',
      'terperosok',
      'kecelakaan',
      'insiden',
      'senggol',
    ],
  },
]

const pattern = (words: string[]) =>
  new RegExp(`(?<![a-z])(?:${words.map((w) => w.replace(/ /g, '\\s+')).join('|')})(?![a-z])`, 'g')

const MATCHERS = KEYWORDS.map((k) => ({
  code: k.code,
  strong: pattern(k.words),
  weak: k.weak ? pattern(k.weak) : null,
}))

/**
 * Saran kategori breakdown dari teks bebas operator (laporan tablet). Kata utuh saja ("rem" cocok, "remuk"
 * tidak). Kategori dengan skor tertinggi menang; seri dimenangkan yang lebih dulu di daftar. null kalau tidak
 * ada kata kunci yang cocok.
 */
export function suggestBreakdownCategory(text: string | null | undefined): string | null {
  if (!text) return null
  const t = text.toLowerCase()
  let best: string | null = null
  let bestScore = 0
  for (const m of MATCHERS) {
    const score = (t.match(m.strong)?.length ?? 0) * 2 + (m.weak ? (t.match(m.weak)?.length ?? 0) : 0)
    if (score > bestScore) {
      best = m.code
      bestScore = score
    }
  }
  return best
}
