import 'server-only'
import { loadGeofences, loadRoadSegments } from '@fms/db'
import type { SitePreview } from '@fms/shared'
import { siteFiles } from '@fms/shared/master'
import { db } from '../../db'
import * as repo from './basemap.repository'
import { buildPreview } from './preview'

export async function preview(): Promise<SitePreview> {
  const [roads, areas, uploaded] = await Promise.all([
    loadRoadSegments(db()),
    loadGeofences(db()),
    repo.active(),
  ])
  return buildPreview({
    // shortcut: peta dasar hasil upload berupa tile, di kartu cuma jalan dan areanya; pakai tile kalau diminta
    image: uploaded ? null : siteFiles.meta().bounds,
    roads: roads.filter((r) => r.isActive),
    areas: areas.filter((a) => a.isActive),
  })
}
