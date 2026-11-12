/** Indeks geofence untuk cek "unit ada di zona mana" dengan cepat (proyeksi meter + bbox). */
import { type BBox, bboxOf, inBBox, type LocalProjection, pointInRing, type XY } from './geo'

export type GeofenceType =
  | 'loading'
  | 'dumping'
  | 'checkpoint'
  | 'speed_zone'
  | 'restricted'
  | 'facility'
  | 'destination'

export type GeofenceInput = {
  id: string
  name: string
  type: GeofenceType
  speedLimitKmh: number | null
  materialCode: string | null
  loaderUnitId: string | null
  nodeId: string | null
  isActive: boolean
  /** Area kerja pemilik kotak `destination`. */
  parentId?: string | null
  props?: Record<string, unknown>
  /** Polygon atau MultiPolygon GeoJSON (lon/lat) */
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] }
}

export type Geofence = Omit<GeofenceInput, 'geometry'> & { polys: XY[][][]; bbox: BBox }

/** Tipe geofence yang batas speed-nya berlaku. */
const LIMIT_TYPES = new Set<GeofenceType>(['speed_zone', 'loading', 'dumping', 'facility'])

export class GeofenceIndex {
  private list: Geofence[] = []
  /** parentId -> kotak destination aktif yang parent-nya juga aktif */
  private dest = new Map<string, Geofence>()

  constructor(
    private readonly proj: LocalProjection,
    inputs: GeofenceInput[] = [],
  ) {
    this.load(inputs)
  }

  load(inputs: GeofenceInput[]): void {
    this.list = inputs.map((g) => {
      const polysLL = g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates
      const polys = polysLL.map((rings) =>
        rings.map((ring) => ring.map(([lon, lat]) => this.proj.toXY(lon ?? 0, lat ?? 0))),
      )
      const { geometry: _g, ...rest } = g
      return { ...rest, polys, bbox: bboxOf(polys.flat(2)) }
    })
    const active = new Set(this.list.filter((g) => g.isActive).map((g) => g.id))
    this.dest = new Map(
      this.list
        .filter((g) => g.type === 'destination' && g.isActive && g.parentId && active.has(g.parentId))
        .map((g) => [g.parentId as string, g]),
    )
  }

  /** Kotak destination area kerja (cuma kalau kotak dan area kerjanya aktif). */
  destinationOf(parentId: string): Geofence | undefined {
    return this.dest.get(parentId)
  }

  all(): readonly Geofence[] {
    return this.list
  }

  get(id: string): Geofence | undefined {
    return this.list.find((g) => g.id === id)
  }

  /** Geofence aktif yang memuat titik. */
  containing(p: XY): Geofence[] {
    const out: Geofence[] = []
    for (const g of this.list) {
      if (!g.isActive || !inBBox(p, g.bbox)) continue
      for (const rings of g.polys) {
        const [outer, ...holes] = rings
        if (outer && pointInRing(p, outer) && !holes.some((h) => pointInRing(p, h))) {
          out.push(g)
          break
        }
      }
    }
    return out
  }

  /** Batas speed paling ketat dari geofence yang memuat titik, plus id sumbernya. */
  zoneLimit(zones: readonly Geofence[]): { kmh: number; ref: string } | null {
    let best: { kmh: number; ref: string } | null = null
    for (const g of zones) {
      if (!LIMIT_TYPES.has(g.type) || g.speedLimitKmh == null) continue
      if (!best || g.speedLimitKmh < best.kmh) best = { kmh: g.speedLimitKmh, ref: g.id }
    }
    return best
  }
}
