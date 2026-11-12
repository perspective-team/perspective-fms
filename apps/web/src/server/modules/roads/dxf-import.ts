import 'server-only'
import type { SignType } from '@fms/shared'
import DxfParser from 'dxf-parser'
import { tr } from '@/lib/i18n'
import { AppError } from '../../http'

/** Kandidat dari DXF: blok rambu (INSERT) atau titik STA (POINT), koordinat gambar (m). */
export type DxfCandidate = {
  kind: 'sign' | 'sta'
  block: string | null
  x: number
  y: number
  text: string | null
}

/** Teks terdekat sejauh ini (m) jadi label rambu/STA. */
const TEXT_NEAR_M = 10
export const MAX_CANDIDATES = 500

type Pt = { x: number; y: number }
type Ent = { type: string; name?: string; position?: Pt; startPoint?: Pt; text?: string }

/** Kode format MTEXT (`{\fArial;...}`, `\P`, `\~`) dibuang, jadi teks biasa satu baris. */
function plainText(s: string): string {
  return s
    .replace(/\\P/g, ' ')
    .replace(/\\~/g, ' ')
    .replace(/\\[A-Za-z][^;\\{}]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Baca DXF ASCII: INSERT = calon rambu (nama blok), POINT = STA manual, TEXT/MTEXT terdekat <= 10 m = label.
 * Entitas lain dihitung `skipped` (jalan digambar di Site Editor).
 * shortcut: satuan gambar dianggap meter ($INSUNITS diabaikan); tambah konversi kalau ada file dalam mm/feet.
 */
export function parseDxf(text: string): { candidates: DxfCandidate[]; skipped: number } {
  let entities: Ent[]
  try {
    const dxf = new DxfParser().parseSync(text)
    if (!dxf || !Array.isArray(dxf.entities) || !/^\s*(0|999)\s*$/m.test(text.slice(0, 200)))
      throw new Error('kosong')
    entities = dxf.entities as unknown as Ent[]
  } catch {
    throw new AppError(
      400,
      'DXF_INVALID',
      tr('File bukan DXF teks yang bisa dibaca. Simpan ulang dari CAD sebagai DXF ASCII.'),
    )
  }
  const texts: (Pt & { text: string })[] = []
  const found: Omit<DxfCandidate, 'text'>[] = []
  let skipped = 0
  for (const e of entities) {
    const at = e.position ?? e.startPoint
    if ((e.type === 'TEXT' || e.type === 'MTEXT') && at && e.text)
      texts.push({ x: at.x, y: at.y, text: plainText(e.text) })
    else if (e.type === 'INSERT' && at) found.push({ kind: 'sign', block: e.name ?? null, x: at.x, y: at.y })
    else if (e.type === 'POINT' && at) found.push({ kind: 'sta', block: null, x: at.x, y: at.y })
    else skipped++
  }
  if (found.length === 0)
    throw new AppError(400, 'DXF_EMPTY', tr('Tidak ada blok rambu (INSERT) atau titik (POINT) di file ini.'))
  if (found.length > MAX_CANDIDATES)
    throw new AppError(400, 'DXF_TOO_MANY', tr('File berisi lebih dari 500 rambu/titik. Pecah filenya dulu.'))
  const candidates = found.map((c) => {
    let best: { d: number; text: string } | null = null
    for (const t of texts) {
      const d = Math.hypot(t.x - c.x, t.y - c.y)
      if (d <= TEXT_NEAR_M && (!best || d < best.d)) best = { d, text: t.text }
    }
    return { ...c, text: best?.text || null }
  })
  return { candidates, skipped }
}

const KEYWORDS: [RegExp, SignType][] = [
  [/BATAS|SPEED|KECEPATAN/, 'speed_limit'],
  [/STOP/, 'stop'],
  [/TANJAK|UPHILL/, 'uphill'],
  [/TURUN|DOWNHILL/, 'downhill'],
  [/TIKUNG|CURVE/, 'sharp_curve'],
  [/SIMPANG|INTERSECT/, 'intersection'],
  [/DEBU|DUST/, 'dust'],
  [/ALAT|EQUIP/, 'equipment_area'],
  // "menyalip" = me + nyalip
  [/SALIP|NYALIP|OVERTAK/, 'no_overtaking'],
]

/** Tebak jenis rambu dari nama blok CAD (kata kunci). null = belum dipetakan. */
export function guessSignType(block: string): SignType | null {
  const b = block.toUpperCase()
  return KEYWORDS.find(([re]) => re.test(b))?.[1] ?? null
}

/** Angka batas dari teks rambu: bilangan bulat pertama 5 sampai 80. */
export function limitFromText(text: string | null): number | null {
  const m = text?.match(/\d+/)
  const n = m ? Number(m[0]) : Number.NaN
  return n >= 5 && n <= 80 ? n : null
}
