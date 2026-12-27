/**
 * Import fleet dari Excel (F-4): template, baca sheet, dan ubah sel jadi draft fleet. Tanpa DB; aturan bisnis
 * (front dipakai, truk cocok, rute) tetap di `validateFleetDraft` + Setting fleet.
 */
import type { FleetDraft } from '@fms/domain'
import { loadBrand } from '@fms/shared/config'
import ExcelJS from 'exceljs'
import { tr } from '@/lib/i18n'

/** Kolom sheet "Fleet" (urutan template). Judul kolom tetap Bahasa Indonesia, sama di semua bahasa tampilan. */
export const IMPORT_COLUMNS = [
  { key: 'name', header: 'Nama fleet', width: 24 },
  { key: 'front', header: 'Front loading', width: 24 },
  { key: 'material', header: 'Material', width: 12 },
  { key: 'dump', header: 'Dumping point', old: 'Titik buang', width: 24 },
  { key: 'trucks', header: 'Truk', width: 40 },
  { key: 'active', header: 'Aktif', width: 8 },
] as const
type Key = (typeof IMPORT_COLUMNS)[number]['key']

export const IMPORT_MAX_ROWS = 50
export const SHEET_NAME = 'Fleet'

export type RawRow = { n: number } & Record<Key, string>

export type ImportLookups = {
  fronts: { id: string; name: string }[]
  materials: { code: string; name: string }[]
  dumps: { id: string; name: string; materialCode: string | null }[]
  trucks: { unitId: string; modelId: string }[]
}

const norm = (s: string) => s.trim().toLowerCase()

/** Baca sheet "Fleet" (atau sheet pertama). Baris judul dicari dari isi kolomnya, baris kosong dilewati. */
export async function readFleetSheet(file: ArrayBuffer): Promise<{ rows: RawRow[] } | { error: string }> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(file)
  } catch {
    return { error: tr('File bukan Excel (.xlsx) yang valid. Unduh template lalu isi ulang.') }
  }
  const ws = wb.getWorksheet(SHEET_NAME) ?? wb.worksheets[0]
  if (!ws) return { error: tr('File Excel kosong. Unduh template lalu isi ulang.') }
  let cols: Partial<Record<Key, number>> | null = null
  const rows: RawRow[] = []
  ws.eachRow((row, n) => {
    const text = (i: number) => String(row.getCell(i).text ?? '').trim()
    if (!cols) {
      const found: Partial<Record<Key, number>> = {}
      row.eachCell((cell, i) => {
        const title = norm(String(cell.text ?? ''))
        // file dari template sebelum 27 Des masih memakai judul lama
        const c = IMPORT_COLUMNS.find(
          (x) => norm(x.header) === title || ('old' in x && norm(x.old) === title),
        )
        if (c) found[c.key] = i
      })
      if (Object.keys(found).length >= 3) cols = found
      return
    }
    const header = cols
    const r = { n } as RawRow
    for (const c of IMPORT_COLUMNS) r[c.key] = header[c.key] ? text(header[c.key] as number) : ''
    if (IMPORT_COLUMNS.some((c) => r[c.key] !== '')) rows.push(r)
  })
  if (!cols)
    return {
      error: tr(
        'Judul kolom tidak cocok dengan template (Nama fleet, Front loading, Material, ...). Unduh template lalu isi ulang.',
      ),
    }
  const missing = IMPORT_COLUMNS.filter(
    (c) => c.key !== 'active' && !(cols as Partial<Record<Key, number>>)[c.key],
  )
  if (missing.length > 0)
    return {
      error: tr(
        'Kolom {0} tidak ada. Unduh template lalu isi ulang.',
        missing.map((c) => c.header).join(', '),
      ),
    }
  if (rows.length === 0) return { error: tr('Belum ada baris fleet di sheet Fleet. Isi mulai baris 2.') }
  if (rows.length > IMPORT_MAX_ROWS)
    return { error: tr('Maksimal {0} fleet per file. Pecah jadi beberapa file.', IMPORT_MAX_ROWS) }
  return { rows }
}

const YES = new Set(['', 'ya', 'y', 'yes', 'aktif', 'active', 'true', '1'])
const NO = new Set(['tidak', 't', 'no', 'n', 'nonaktif', 'inactive', 'false', '0'])

/**
 * Sel Excel jadi draft fleet + pesan per sel yang salah (kosong, kode tidak dikenal, Aktif bukan Ya/Tidak).
 * Kode boleh huruf kecil; front, material, dan titik buang boleh kode/ID atau nama.
 */
export function rowToDraft(
  r: RawRow,
  l: ImportLookups,
): { draft: FleetDraft; dumpName: string | null; errors: string[] } {
  const errors: string[] = []
  const front = l.fronts.find((f) => norm(f.id) === norm(r.front) || norm(f.name) === norm(r.front))
  if (!r.front) errors.push(tr('Kolom Front loading kosong. Isi ID atau nama front loading.'))
  else if (!front)
    errors.push(tr('Front loading {0} tidak dikenal. Pakai ID atau nama dari sheet Petunjuk.', r.front))

  const material = l.materials.find(
    (m) => norm(m.code) === norm(r.material) || norm(m.name) === norm(r.material),
  )
  if (!r.material) errors.push(tr('Kolom Material kosong. Isi kode material, mis. COAL.'))
  else if (!material)
    errors.push(tr('Material {0} tidak dikenal. Pakai kode dari sheet Petunjuk.', r.material))

  const dump = l.dumps.find((d) => norm(d.id) === norm(r.dump) || norm(d.name) === norm(r.dump))
  if (!r.dump) errors.push(tr('Kolom Dumping point kosong. Isi ID atau nama dumping point.'))
  else if (!dump)
    errors.push(tr('Dumping point {0} tidak dikenal. Pakai ID atau nama dari sheet Petunjuk.', r.dump))

  const known = new Set(l.trucks.map((t) => t.unitId))
  const truckIds = [
    ...new Set(
      r.trucks
        .split(/[\s,;]+/)
        .map((t) => t.toUpperCase())
        .filter(Boolean),
    ),
  ]
  const unknown = truckIds.filter((t) => !known.has(t))
  if (unknown.length > 0)
    errors.push(tr('Truk {0} tidak dikenal. Pakai kode dari sheet Petunjuk.', unknown.join(', ')))

  const active = norm(r.active)
  if (!YES.has(active) && !NO.has(active)) errors.push(tr('Kolom Aktif diisi Ya atau Tidak.'))

  return {
    draft: {
      name: r.name.trim(),
      loadGeofenceId: front?.id ?? null,
      materialCode: material?.code ?? null,
      dumpGeofenceId: dump?.id ?? null,
      truckIds: truckIds.filter((t) => known.has(t)),
      isActive: !NO.has(active),
    },
    dumpName: dump?.name ?? null,
    errors,
  }
}

const bold = (row: ExcelJS.Row) => {
  row.font = { bold: true }
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E7E1' } }
}

/** Template: sheet "Fleet" (judul kolom saja) + "Petunjuk" (cara isi dan kode yang boleh dipakai). */
export async function buildTemplate(l: ImportLookups): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = loadBrand().name
  const ws = wb.addWorksheet(SHEET_NAME, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }))
  bold(ws.getRow(1))

  const help = wb.addWorksheet('Petunjuk')
  help.getColumn(1).width = 28
  help.getColumn(2).width = 36
  help.getColumn(3).width = 16
  const lines = [
    tr('Isi sheet Fleet mulai baris 2, satu baris satu fleet (maksimal {0}).', IMPORT_MAX_ROWS),
    tr('Front loading: ID atau nama front loading, mis. GF-LZ-05.'),
    tr('Material: kode atau nama material. Dumping point: ID atau nama dumping point.'),
    tr('Truk: kode dump truck dipisah koma, boleh kosong. Aktif: Ya atau Tidak (kosong = Ya).'),
    tr('Nama fleet yang sudah ada dilewati, jadi file yang sama aman diimport ulang.'),
    tr('Contoh: Fleet EX-05 | GF-LZ-05 | COAL | GF-DZ-ROM | DT-305, DT-306 | Ya'),
  ]
  for (const t of lines) help.addRow([t])
  const table = (title: string, head: string[], rows: string[][]) => {
    help.addRow([])
    help.addRow([title]).font = { bold: true }
    bold(help.addRow(head))
    for (const r of rows) help.addRow(r)
  }
  table(
    tr('Front loading'),
    ['ID', tr('Nama')],
    l.fronts.map((f) => [f.id, f.name]),
  )
  table(
    tr('Material'),
    [tr('Kode'), tr('Nama')],
    l.materials.map((m) => [m.code, m.name]),
  )
  table(
    tr('Dumping point'),
    ['ID', tr('Nama'), tr('Material')],
    l.dumps.map((d) => [d.id, d.name, d.materialCode ?? tr('Semua')]),
  )
  table(
    tr('Truk'),
    [tr('Kode'), tr('Model')],
    l.trucks.map((t) => [t.unitId, t.modelId]),
  )
  return Buffer.from(await wb.xlsx.writeBuffer())
}
