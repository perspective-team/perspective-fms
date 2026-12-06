import type { P2hAction } from '@fms/domain'
import type { SessionSource } from '@fms/shared'

/**
 * Checklist P2H lama (dump truck Site Bukit Arang). Sejak Fase 7 formulir tablet datang dari template di DB
 * (`p2h_template`, seed `data/master/p2h-templates.json` untuk bka). Daftar ini tinggal jadi label cadangan untuk
 * sesi lama yang disimpan tanpa `templateId`, dan sumber kamus terjemahan label checklist bka.
 */
export const P2H_SECTIONS = [
  {
    key: 'A',
    title: 'Pemeriksaan di luar kabin',
    hint: 'Keliling unit, mesin mati',
    items: [
      { key: 'a01', label: 'Level oli engine' },
      { key: 'a02', label: 'Level air radiator' },
      { key: 'a03', label: 'Level minyak kopling' },
      { key: 'a04', label: 'Level oli hidrolik' },
      { key: 'a05', label: 'Drain compressor tank (tangki udara)' },
      { key: 'a06', label: 'Drain water separator' },
      { key: 'a07', label: 'Level oli power steering' },
      { key: 'a08', label: 'Kebersihan alat' },
      { key: 'a09', label: 'Tidak ada keluhan dari operasi sebelumnya' },
      { key: 'a10', label: 'Kondisi radiator dan baut mounting kabin' },
      { key: 'a11', label: 'Kondisi kabin (kaca spion, kaca depan, wiper, tangga, bumper)' },
      { key: 'a12', label: 'Kondisi lampu kerja depan dan belakang' },
      { key: 'a13', label: 'Shock absorber, tie rod, king pin, dan baut lainnya' },
      { key: 'a14', label: 'Kondisi cylinder dump, baut bracket cylinder dump, dan hose hydraulic' },
      { key: 'a15', label: 'Baut mounting transmisi, mounting engine, propeller shaft, dan differential' },
      { key: 'a16', label: 'Kondisi ban dan baut roda' },
      { key: 'a17', label: 'Kondisi trunnion, cover bearing hub, dan final drive' },
      { key: 'a18', label: 'Kondisi dump, pin dump, tail gate, dan rantai lock tail gate' },
      {
        key: 'a19',
        label: 'Kondisi spring depan dan belakang, center pin, U-bolt, bracket spring, dan baut',
      },
      { key: 'a20', label: 'Kondisi fuel tank dan clamp pengikat' },
      { key: 'a21', label: 'Kondisi air cleaner dan pre-cleaner' },
      { key: 'a22', label: 'Tidak ada kebocoran oli, fuel, dan air radiator' },
      { key: 'a23', label: 'Chamber brake, hose angin, dan tidak ada kebocoran angin' },
      { key: 'a24', label: 'Center pin dan baut bracket' },
    ],
  },
  {
    key: 'B',
    title: 'Pemeriksaan di dalam kabin',
    hint: 'Mesin menyala',
    items: [
      { key: 'b01', label: 'Fungsi indikator dan kondisi monitor panel' },
      { key: 'b02', label: 'Fungsi brake, parking brake, dan auxiliary brake' },
      { key: 'b03', label: 'Fungsi steering' },
      { key: 'b04', label: 'Fungsi seat belt' },
      { key: 'b05', label: 'Fungsi lampu kerja depan dan belakang' },
      { key: 'b06', label: 'Fungsi mirror (spion)' },
      { key: 'b07', label: 'Fungsi wiper dan washer' },
      { key: 'b08', label: 'Fungsi klakson' },
      { key: 'b09', label: 'Fungsi hydraulic dump' },
      { key: 'b10', label: 'Fungsi transmisi' },
      { key: 'b11', label: 'Fungsi AC' },
      { key: 'b12', label: 'Kebersihan ruang kabin' },
      { key: 'b13', label: 'Tidak ada keluhan saat pengetesan unit' },
      { key: 'b14', label: 'Tidak ada kebocoran oli, air radiator, dan fuel saat mesin hidup' },
      { key: 'b15', label: 'Tidak ada kebocoran angin saat mesin hidup' },
    ],
  },
] as const

/** Isi `operator_session.p2h` yang dibaca control room. `findings` = snapshot label/kode poin X (sejak Fase 7). */
export type StoredP2h = {
  templateId?: string | null
  failed?: string[]
  warnings?: string[]
  reasons?: Record<string, string | null>
  findings?: Record<string, { label: string; code: string; action: P2hAction }>
  /** semua jawaban tablet (true = baik, false = X); `{}` di sesi simulasi/impor */
  items?: Record<string, boolean>
  hm?: number | null
  note?: string | null
  /** jam kirim (ISO), tidak ada di sesi lama/simulasi */
  at?: string
} | null

/** Satu poin X untuk ditampilkan: label + kode bahaya (null di sesi lama) + alasan operator. */
export type P2hFindingView = {
  key: string
  label: string
  code: string | null
  action: P2hAction | null
  reason: string | null
}

/** Satu poin checklist di rincian sesi: jawaban operator + kode bahaya template (null di sesi lama). */
export type P2hItemAnswer = {
  key: string
  section: string | null
  label: string
  /** true = baik, false = X (rusak), null = tidak ada jawaban tersimpan */
  ok: boolean | null
  reason: string | null
  code: string | null
  action: P2hAction | null
}

/** Rincian P2H + form bugar satu sesi (GET /api/reports/p2h/:sessionId). */
export type P2hSessionDetail = {
  sessionId: number
  shiftDate: string
  shiftName: string
  crew: string
  operatorName: string
  employeeNo: string | null
  unitId: string
  source: SessionSource
  p2h: {
    state: 'pass' | 'fail' | 'none'
    at: string | null
    hm: number | null
    note: string | null
    template: { title: string; docNo: string | null; revision: string | null } | null
    items: P2hItemAnswer[]
    findings: P2hFindingView[]
  }
  /** null = form bugar belum diisi */
  fit: { at: string; answers: Record<'slept6h' | 'medication' | 'problem' | 'ready', boolean> } | null
}

const LEGACY_LABEL = new Map<string, string>(
  P2H_SECTIONS.flatMap((s) => s.items.map((i) => [i.key, i.label] as [string, string])),
)

/** Label checklist lama (sesi tanpa template), null = kunci tidak dikenal. */
export const legacyP2hLabel = (key: string): string | null => LEGACY_LABEL.get(key) ?? null

/** Poin X sesi (stop = `failed`, boleh jalan = `warnings`) dengan label template, atau label checklist lama. */
export function p2hFindingViews(p: StoredP2h, which: 'failed' | 'warnings'): P2hFindingView[] {
  return (p?.[which] ?? []).map((key) => {
    const f = p?.findings?.[key]
    return {
      key,
      label: f?.label ?? LEGACY_LABEL.get(key) ?? key,
      code: f?.code ?? null,
      action: f?.action ?? null,
      reason: p?.reasons?.[key] ?? null,
    }
  })
}
