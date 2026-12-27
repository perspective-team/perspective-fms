/** Tutup shift dan ritase kembar: aturan yang sama untuk koreksi (web) dan ritase dari alat (worker). */
import type { Db } from '../client'

type ShiftKey = { shiftDate: string; shiftCode: string }

/** Semua penulis data satu shift antre di sini, jadi tidak ada yang menyelinap di sela penutupan. Panggil di transaksi. */
export async function lockShift(sql: Db, s: ShiftKey): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`shift_close:${s.shiftDate}:${s.shiftCode}`}))`
}

export async function isShiftClosed(sql: Db, s: ShiftKey): Promise<boolean> {
  const [r] = await sql`
    SELECT 1 FROM shift_close WHERE shift_date = ${s.shiftDate} AND shift_code = ${s.shiftCode}`
  return !!r
}

/**
 * Ada ritase lain unit itu dalam 2 menit dari `at`: hampir pasti ritase yang sama. `addedOnly` = cuma yang ditambah
 * control room dan masih dihitung.
 */
export async function tripNear(
  sql: Db,
  p: { unitId: string; at: Date; addedOnly?: boolean },
): Promise<boolean> {
  const [r] = await sql`
    SELECT 1 FROM cycle WHERE unit_id = ${p.unitId}
      AND dump_end_at BETWEEN ${new Date(p.at.getTime() - 120_000)} AND ${new Date(p.at.getTime() + 120_000)}
      ${p.addedOnly ? sql`AND source = 'manual' AND status <> 'suspect'` : sql``}
    LIMIT 1`
  return !!r
}
