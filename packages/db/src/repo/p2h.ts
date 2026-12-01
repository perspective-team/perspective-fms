/** SQL template P2H per kelas unit (tabel p2h_template + p2h_item). Dipakai seed & tablet (Fase 7). */
import type { P2hDangerCodes } from '@fms/domain'
import type { UnitClass } from '@fms/shared'
import type { Db, DbTx } from '../client'

export type P2hDangerCode = 'AA' | 'A' | 'B' | 'C'

export type P2hItem = {
  key: string
  sectionCode: string | null
  sectionTitle: string | null
  sort: number
  label: string
  pic: string | null
  dangerCode: P2hDangerCode
}

export type P2hTemplate = {
  id: string
  docNo: string | null
  revision: string | null
  title: string
  unitClasses: UnitClass[]
  notes: string[]
  /** arti kode bahaya form ini: {"AA": {"action": "stop", "label": "..."}} */
  dangerCodes: P2hDangerCodes
  items: P2hItem[]
}

/** Template aktif untuk satu kelas unit (urut `sort`), lengkap dengan item. Kosong = kelas belum punya template. */
export async function p2hTemplatesForClass(sql: Db | DbTx, cls: UnitClass): Promise<P2hTemplate[]> {
  return sql<P2hTemplate[]>`
    SELECT t.id, t.doc_no, t.revision, t.title, t.unit_classes, t.notes, t.danger_codes,
           coalesce(jsonb_agg(jsonb_build_object(
             'key', i.item_key, 'sectionCode', i.section_code, 'sectionTitle', i.section_title, 'sort', i.sort,
             'label', i.label, 'pic', i.pic, 'dangerCode', i.danger_code
           ) ORDER BY i.sort, i.item_key) FILTER (WHERE i.item_key IS NOT NULL), '[]') AS items
    FROM p2h_template t
    LEFT JOIN p2h_item i ON i.template_id = t.id
    WHERE t.is_active AND ${cls} = ANY (t.unit_classes)
    GROUP BY t.id
    ORDER BY t.sort, t.id`
}

/** Template P2H unit ini (yang pertama untuk kelasnya). Null = kelas tanpa formulir P2H (alat diam). */
export async function p2hTemplateForUnit(sql: Db | DbTx, unitId: string): Promise<P2hTemplate | null> {
  const [u] = await sql<{ cls: UnitClass }[]>`SELECT class AS cls FROM unit WHERE id = ${unitId}`
  if (!u) return null
  return (await p2hTemplatesForClass(sql, u.cls))[0] ?? null
}
