/** Pengaturan site dari halaman Pengaturan (tabel site_setting). */
import {
  DEFAULT_FLEET_TRUCKS,
  EMPTY_SETTINGS,
  fleetLimitSchema,
  ruleOverridesSchema,
  type SiteSettings,
  targetOverridesSchema,
} from '@fms/shared'
import type { Db, DbTx } from '../client'

/** Baca override. Nilai rusak di DB diabaikan (pakai default) supaya worker tidak mati. */
export async function loadSettings(sql: Db | DbTx): Promise<SiteSettings> {
  const rows = await sql<{ key: string; value: unknown }[]>`SELECT key, value FROM site_setting`
  const out: SiteSettings = { ...EMPTY_SETTINGS }
  for (const r of rows) {
    if (r.key === 'rules') {
      const p = ruleOverridesSchema.safeParse(r.value)
      if (p.success) out.rules = p.data
    } else if (r.key === 'targets') {
      const p = targetOverridesSchema.safeParse(r.value)
      if (p.success) out.targets = p.data
    }
  }
  return out
}

/** Hauler terbanyak per fleet di site ini. Belum diatur atau nilainya rusak = bawaan. */
export async function loadFleetLimit(sql: Db | DbTx): Promise<number> {
  const [r] = await sql<{ value: unknown }[]>`SELECT value FROM site_setting WHERE key = 'fleet_limit'`
  const p = fleetLimitSchema.safeParse(r?.value)
  return p.success ? p.data.maxTrucks : DEFAULT_FLEET_TRUCKS
}

export async function saveSetting(
  sql: Db | DbTx,
  key: 'rules' | 'targets' | 'fleet_limit',
  value: unknown,
  actor: string | null,
): Promise<void> {
  await sql`
    INSERT INTO site_setting (key, value, updated_by, updated_at)
    VALUES (${key}, ${sql.json(value as never)}, ${actor}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`
}

/**
 * Pastikan target shift ada (worker memanggil ini tiap ganti shift; seed cuma mengisi sampai besok).
 * Target yang sudah ada tidak ditimpa.
 */
export async function ensureShiftTargets(
  sql: Db | DbTx,
  shiftDate: string,
  shiftCode: string,
  perShift: Record<string, number>,
): Promise<void> {
  const rows = Object.entries(perShift).map(([materialCode, target]) => ({
    shiftDate,
    shiftCode,
    materialCode,
    target,
  }))
  if (rows.length === 0) return
  await sql`INSERT INTO shift_target ${sql(rows)} ON CONFLICT DO NOTHING`
}
