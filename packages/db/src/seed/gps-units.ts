/**
 * Unit dengan GPS asli dari `.env` (`SEED_GPS_UNITS`), ditambahkan seed di luar data bawaan site. Sengaja tidak masuk
 * `units.json`: isi file itu digerakkan simulator dan diberi histori buatan. Plat nomor dan IMEI kendaraan asli juga
 * tidak boleh ikut ter-commit.
 */
import { SITE_ID_RE, UNIT_ID_RE } from '@fms/shared'
import type { EquipmentModel } from '@fms/shared/master'
import type { Db } from '../client'

export type GpsUnit = { id: string; imei: string; modelId: string; cls: string }

/** `<site>:<kode unit>:<imei>[:<id model>]`, dipisah koma. Return unit milik `site`. Salah tulis = error, bukan dilewati. */
export function parseGpsUnits(value: string | undefined, site: string, models: EquipmentModel[]): GpsUnit[] {
  const units: GpsUnit[] = []
  for (const entry of (value ?? '').split(',').map((s) => s.trim())) {
    if (!entry) continue
    const [siteId = '', code = '', imei = '', model] = entry.split(':').map((s) => s.trim())
    const id = code.toUpperCase()
    if (!SITE_ID_RE.test(siteId) || !UNIT_ID_RE.test(id) || !/^\d{15}$/.test(imei))
      throw new Error(
        `SEED_GPS_UNITS "${entry}" tidak sah. Format: <site>:<kode unit>:<imei 15 angka>[:<id model>]`,
      )
    if (siteId !== site) continue
    const m = models.find((x) => (model ? x.id === model : x.cls === 'light_vehicle'))
    if (!m)
      throw new Error(
        `SEED_GPS_UNITS ${id}: ${model ? `model "${model}"` : 'model kendaraan ringan'} tidak ada di site ${site}. Sebut salah satu: ${models.map((x) => x.id).join(', ')}`,
      )
    units.push({ id, imei, modelId: m.id, cls: m.cls })
  }
  return units
}

export async function insertGpsUnits(sql: Db, units: GpsUnit[]): Promise<number> {
  if (units.length === 0) return 0
  await sql`INSERT INTO unit ${sql(
    units.map((u) => ({
      id: u.id,
      modelId: u.modelId,
      class: u.cls,
      devices: sql.json({ gps_imei: u.imei, fuel_flow_meter: null, dashcam: null, tablet: null }),
    })),
  )}`
  return units.length
}
