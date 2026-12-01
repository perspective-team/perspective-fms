/** Baris seed p2h_template + p2h_item dari `p2h-templates.json` profil aktif (murni, tanpa IO). */
import { UNIT_CLASSES, type UnitClass } from '@fms/shared'
import type { P2hTemplateFile } from '@fms/shared/master'

/**
 * Kelas alat diam (tower lamp, genset): form klien tidak punya P2H untuk ini, jadi tidak diberi template.
 * Tablet di unit seperti ini cuma meminta HM awal (P2H langsung lolos).
 */
export const P2H_NO_FORM_CLASSES: readonly UnitClass[] = ['tower_light', 'genset']

export type P2hTemplateRow = {
  id: string
  docNo: string | null
  revision: string | null
  title: string
  unitClasses: string[]
  notes: string[]
  dangerCodes: P2hTemplateFile['danger_codes']
  sort: number
}

export type P2hItemRow = {
  templateId: string
  itemKey: string
  sectionCode: string
  sectionTitle: string | null
  sort: number
  label: string
  pic: string | null
  dangerCode: string
}

/**
 * Aturan kelas tanpa template: kelas bergerak (mis. light_vehicle di WBN) ikut template yang memuat
 * `dump_truck` (form kendaraan umum DT/WT/FT/ST/MH); kelas di `P2H_NO_FORM_CLASSES` tidak dapat template.
 * Kunci item = `key` di file, atau `i` + `seq` dua digit (form klien tidak punya kunci).
 */
export function p2hSeedRows(templates: P2hTemplateFile[]): {
  templates: P2hTemplateRow[]
  items: P2hItemRow[]
} {
  const covered = new Set(templates.flatMap((t) => t.unit_classes))
  const orphans = UNIT_CLASSES.filter((c) => !covered.has(c) && !P2H_NO_FORM_CLASSES.includes(c))
  const general = templates.find((t) => t.unit_classes.includes('dump_truck'))
  const rows: P2hTemplateRow[] = templates.map((t, i) => ({
    id: t.id,
    docNo: t.doc_no,
    revision: t.revision,
    title: t.title,
    unitClasses: t === general ? [...t.unit_classes, ...orphans] : t.unit_classes,
    notes: t.notes,
    dangerCodes: t.danger_codes,
    sort: i + 1,
  }))
  const items = templates.flatMap((t) => {
    const titles = new Map(t.sections.map((s) => [s.code, s.title]))
    const seen = new Set<string>()
    return t.items.map((it) => {
      const itemKey = it.key ?? `i${String(it.seq).padStart(2, '0')}`
      if (seen.has(itemKey)) throw new Error(`Template P2H ${t.id}: kunci item ${itemKey} dobel`)
      if (!t.danger_codes[it.danger_code])
        throw new Error(`Template P2H ${t.id}: kode bahaya ${it.danger_code} tidak ada di danger_codes`)
      seen.add(itemKey)
      return {
        templateId: t.id,
        itemKey,
        sectionCode: it.section,
        sectionTitle: titles.get(it.section) ?? null,
        sort: it.seq,
        label: it.label,
        pic: it.pic,
        dangerCode: it.danger_code,
      }
    })
  })
  return { templates: rows, items }
}
