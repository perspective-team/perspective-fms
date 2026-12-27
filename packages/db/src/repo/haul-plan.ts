/** Plan bulanan hauling per kelompok (internal/eksternal) dan pengisian kelompok unit/fleet dari profil site. */
import type { HaulGroup, HaulPlan } from '@fms/shared'
import type { Db, DbTx } from '../client'

type Sql = Db | DbTx

const rowOf = (p: HaulPlan) => ({
  haulGroup: p.group,
  month: `${p.month}-01`,
  productionTon: p.productionTon,
  reportedTon: p.reportedTon,
  distanceM: p.distanceM,
  fuelL: p.fuelL,
  fuelRatio: p.fuelRatio,
  ewhH: p.ewhH,
  paUnits: p.paUnits,
  uaUnits: p.uaUnits,
  rainH: p.rainH,
  fogH: p.fogH,
  slipperyH: p.slipperyH,
})

export type HaulPlanRow = HaulPlan & { updatedAt: Date; updatedBy: string | null }

/** Plan urut kelompok lalu bulan. */
export async function haulPlans(sql: Sql): Promise<HaulPlanRow[]> {
  return sql<HaulPlanRow[]>`
    SELECT p.haul_group AS "group", to_char(p.month, 'YYYY-MM') AS month, p.production_ton, p.reported_ton, p.distance_m, p.fuel_l,
           p.fuel_ratio, p.ewh_h, p.pa_units, p.ua_units, p.rain_h, p.fog_h, p.slippery_h,
           p.updated_at, u.full_name AS updated_by
    FROM haul_plan p LEFT JOIN app_user u ON u.id = p.updated_by
    ORDER BY p.haul_group DESC, p.month`
}

/** Tambah plan yang belum ada; bulan yang sudah punya plan tidak disentuh. Hasil: jumlah baris baru. */
export async function insertMissingHaulPlans(sql: Sql, plans: readonly HaulPlan[]): Promise<number> {
  if (plans.length === 0) return 0
  const rows =
    await sql`INSERT INTO haul_plan ${sql(plans.map(rowOf))} ON CONFLICT DO NOTHING RETURNING month`
  return rows.length
}

/** Simpan plan hasil import: bulan yang sama ditimpa. Aktual yang kosong di file tidak menghapus aktual lama. */
export async function upsertHaulPlans(
  sql: Sql,
  plans: readonly HaulPlan[],
  by: { actor: string; at: Date },
): Promise<void> {
  const rows = plans.map((p) => ({ ...rowOf(p), updatedAt: by.at, updatedBy: by.actor }))
  await sql`
    INSERT INTO haul_plan ${sql(rows)}
    ON CONFLICT (haul_group, month) DO UPDATE SET
      production_ton = EXCLUDED.production_ton,
      reported_ton = coalesce(EXCLUDED.reported_ton, haul_plan.reported_ton), distance_m = EXCLUDED.distance_m, fuel_l = EXCLUDED.fuel_l,
      fuel_ratio = EXCLUDED.fuel_ratio, ewh_h = EXCLUDED.ewh_h, pa_units = EXCLUDED.pa_units,
      ua_units = EXCLUDED.ua_units, rain_h = EXCLUDED.rain_h, fog_h = EXCLUDED.fog_h,
      slippery_h = EXCLUDED.slippery_h, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`
}

type Grouped = { id: string; haul_group?: HaulGroup | null }

/** Isi yang masih kosong di database lama (sebelum ada kelompok) dari data profil. Tidak menimpa isian admin. */
export async function fillHaulData(
  sql: Sql,
  d: { units: readonly Grouped[]; fleets: readonly Grouped[]; plans: readonly HaulPlan[] },
): Promise<{ units: number; fleets: number; plans: number }> {
  const fill = async (table: 'unit' | 'fleet', rows: readonly Grouped[]) => {
    const list = rows.filter((r) => r.haul_group)
    if (list.length === 0) return 0
    const done = await sql`
      UPDATE ${sql(table)} t SET haul_group = v.grp
      FROM unnest(${list.map((r) => r.id)}::text[], ${list.map((r) => r.haul_group as string)}::text[]) AS v(id, grp)
      WHERE t.id = v.id AND t.haul_group IS NULL RETURNING t.id`
    return done.length
  }
  return {
    units: await fill('unit', d.units),
    fleets: await fill('fleet', d.fleets),
    plans: await insertMissingHaulPlans(sql, d.plans),
  }
}
