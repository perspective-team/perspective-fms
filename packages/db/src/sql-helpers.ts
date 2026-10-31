import type { Db } from './client'

/** Fragment SQL: GeoJSON geometry (objek) jadi geometry SRID 4326. */
export function geomFromGeoJson(sql: Db, geometry: unknown) {
  return sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326)`
}

/** Fragment SQL: titik lon/lat jadi geometry Point SRID 4326. */
export function pointGeom(sql: Db, lon: number, lat: number) {
  return sql`ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`
}
