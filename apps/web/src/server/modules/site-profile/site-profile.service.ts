import 'server-only'
import { tzLabel } from '@fms/domain'
import {
  KEYS,
  SITE_PROFILES,
  type SiteProfileId,
  type SiteProfileJob,
  siteProfileJobSchema,
} from '@fms/shared'
import {
  activeSiteProfile,
  loadSiteConfig,
  profilePath,
  readJsonFile,
  readRepoFile,
} from '@fms/shared/config'
import { siteFiles } from '@fms/shared/master'
import { tr } from '@/lib/i18n'
import { AppError } from '../../http'
import { redis } from '../../redis'
import { invalidateShiftSchedule } from '../../shift-schedule'
import * as repo from './site-profile.repository'

export type SiteProfileOption = {
  id: SiteProfileId
  siteName: string
  region: string
  timezone: string
  tzLabel: string
  commodity: string
}

function describe(id: SiteProfileId): SiteProfileOption {
  const cfg = loadSiteConfig(id)
  const commodities = readJsonFile<Record<string, { label?: string }>>(
    profilePath('master', 'commodity-profiles.json', id),
  )
  return {
    id,
    siteName: cfg.site.name,
    region: cfg.site.region,
    timezone: cfg.site.timezone,
    tzLabel: tzLabel(cfg.site.timezone),
    commodity: commodities[cfg.commodity_profile]?.label ?? cfg.commodity_profile,
  }
}

async function readJob(): Promise<SiteProfileJob | null> {
  const raw = await redis().get(KEYS.siteProfileJob)
  if (!raw) return null
  try {
    const p = siteProfileJobSchema.safeParse(JSON.parse(raw))
    return p.success ? p.data : null
  } catch {
    return null
  }
}

/**
 * Layer peta (pit, disposal, label) profil aktif. Basemap tetap gambar bka di `/map`, tapi nama pit/dump
 * ikut profil. `LinearRing` (bukan GeoJSON standar) jadi `LineString` untuk MapLibre, sama dengan sync-assets.
 */
export function layout() {
  const fc = siteFiles.layout()
  return {
    ...fc,
    features: fc.features.map((f: { geometry?: { type?: string } }) =>
      f.geometry?.type === 'LinearRing' ? { ...f, geometry: { ...f.geometry, type: 'LineString' } } : f,
    ),
  }
}

/** File peta yang boleh disajikan `/api/map/site/<file>` beserta tipenya. */
const SITE_FILES: Record<string, string> = {
  'site-meta.json': 'application/json',
  'road-nodes.geojson': 'application/geo+json',
  'road-network.geojson': 'application/geo+json',
  'km-markers.geojson': 'application/geo+json',
  'cameras.geojson': 'application/geo+json',
  'contours.geojson': 'application/geo+json',
  'basemap-dark.webp': 'image/webp',
  'basemap-dark@2x.webp': 'image/webp',
  'basemap-light.webp': 'image/webp',
  'basemap-light@2x.webp': 'image/webp',
}

/** Isi file peta profil aktif (jatuh ke file bka kalau profil tidak punya), atau null kalau nama tidak dikenal. */
export function siteFile(name: string): { body: Buffer; type: string } | null {
  const type = SITE_FILES[name]
  if (!type) return null
  return { body: readRepoFile(profilePath('site', name)), type }
}

/** Profil aktif, pilihan profil, dan status ganti profil terakhir (dibaca ulang Pengaturan tiap 2 detik saat proses). */
export async function status() {
  const [active, job] = await Promise.all([repo.activeProfile(), readJob()])
  // seed baru selesai tapi proses web masih memegang profil lama: muat ulang di request berikutnya
  if (active !== activeSiteProfile()) invalidateShiftSchedule()
  return { active, profiles: SITE_PROFILES.map(describe), job }
}

/**
 * Ganti site dari aplikasi dikunci (Abel 21 Des): dulu worker seed ulang di database yang sama, jadi semua data
 * site sekarang hilang. Sekarang tiap site punya schema sendiri dan pindah site lewat `make site-prod SITE=..`
 * di server (app harus dinyalakan ulang dengan akun database site lain, yang tidak bisa dilakukan web). Perintah worker
 * `site_profile_switch` dibiarkan untuk status lama, tapi tidak dikirim lagi.
 */
export async function requestSwitch(profile: SiteProfileId, _actor: string): Promise<never> {
  const active = await repo.activeProfile()
  if (profile === active)
    throw new AppError(409, 'SITE_PROFILE_ACTIVE', tr('Profil ini sudah aktif. Pilih profil lain.'))
  throw new AppError(
    409,
    'SITE_PROFILE_LOCKED',
    tr(
      'Ganti site sekarang lewat server supaya data site lain tidak hilang. Jalankan make site-prod SITE={0} di server.',
      profile,
    ),
  )
}
