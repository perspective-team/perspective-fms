import 'server-only'
import { tzLabel } from '@fms/domain'
import {
  CHANNELS,
  KEYS,
  SITE_PROFILES,
  type SiteProfileId,
  type SiteProfileJob,
  siteProfileJobBusy,
  siteProfileJobSchema,
  workerCommandSchema,
} from '@fms/shared'
import { activeSiteProfile, loadSiteConfig, profilePath, readJsonFile } from '@fms/shared/config'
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

/** Profil aktif, pilihan profil, dan status ganti profil terakhir (dibaca ulang Pengaturan tiap 2 detik saat proses). */
export async function status() {
  const [active, job] = await Promise.all([repo.activeProfile(), readJob()])
  // seed baru selesai tapi proses web masih memegang profil lama: muat ulang di request berikutnya
  if (active !== activeSiteProfile()) invalidateShiftSchedule()
  return { active, profiles: SITE_PROFILES.map(describe), job }
}

/**
 * Minta worker seed ulang dengan profil lain. Web tidak menjalankan seed: status `queued` ditulis ke Redis,
 * perintah dikirim ke worker. Audit ditulis worker sesudah seed (audit_log ikut dikosongkan seed).
 */
export async function requestSwitch(profile: SiteProfileId, actor: string) {
  const active = await repo.activeProfile()
  if (profile === active)
    throw new AppError(409, 'SITE_PROFILE_ACTIVE', tr('Profil ini sudah aktif. Pilih profil lain.'))
  const prev = await readJob()
  if (siteProfileJobBusy(prev, Date.now()))
    throw new AppError(
      409,
      'SITE_PROFILE_BUSY',
      tr('Ganti profil site masih berjalan. Tunggu sampai selesai, lalu coba lagi.'),
    )
  const job: SiteProfileJob = {
    state: 'queued',
    profile,
    from: active,
    actor,
    step: 'queued',
    message: null,
    requestedAt: new Date().toISOString(),
    finishedAt: null,
  }
  const r = redis()
  await r.set(KEYS.siteProfileJob, JSON.stringify(job))
  const cmd = workerCommandSchema.parse({ cmd: 'site_profile_switch', profile, actor })
  const receivers = await r.publish(CHANNELS.workerCommand, JSON.stringify(cmd))
  if (receivers === 0) {
    // tidak ada worker yang mendengar: status dikembalikan, data tidak berubah
    if (prev) await r.set(KEYS.siteProfileJob, JSON.stringify(prev))
    else await r.del(KEYS.siteProfileJob)
    throw new AppError(
      503,
      'WORKER_OFFLINE',
      tr('Worker tidak jalan, profil tidak diganti. Nyalakan worker (make up atau make dev) lalu coba lagi.'),
    )
  }
  return status()
}
