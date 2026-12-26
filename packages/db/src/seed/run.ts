/**
 * `pnpm seed`: kosongkan tabel lalu isi ulang master, peta, dan (nanti) histori. Aman diulang.
 *   --only=master   hanya master + peta
 *   SITE_PROFILE=wbn  profil site yang di-seed (bka|wbn|mbma); kosong = profil yang tersimpan di DB (default bka)
 *                     Dengan `FMS_SITE` (database per site, `make site`) profil harus sama dengan site itu.
 * Tahap dicetak ke stdout (`Master & peta:`, `Histori`); worker membacanya untuk progres ganti profil.
 * `pnpm --filter @fms/db user --username=.. --role=.. --name=..`: buat/perbarui satu akun tanpa
 *   mengosongkan apa pun (password dari env FMS_NEW_PASSWORD). Cara pakai lengkap: ./args.ts.
 */

import { siteTimeZone } from '@fms/domain'
import { KEYS, STREAMS } from '@fms/shared'
import { loadRootEnv, loadSiteConfig } from '@fms/shared/config'
import { masterFiles } from '@fms/shared/master'
import { createRedis } from '@fms/shared/redis'
import { closeDb, getDb } from '../client'
import { fillHaulData } from '../repo/haul-plan'
import { activateSiteProfile, saveSiteProfile } from '../repo/site-profile'
import { refreshStateDaily } from '../repo/state-daily'
import { seedActivity } from './activity'
import { parseSeedCommand } from './args'
import { seedHistory } from './history'
import { hasImportedHistory, seedImportedHistory } from './import'
import { seedMaster, truncateAll } from './master'
import { addUser, checkNewPassword } from './user'

loadRootEnv()

async function main() {
  // paling awal, sebelum konek DB: argumen salah tidak boleh jatuh ke seed penuh
  const command = parseSeedCommand(process.argv.slice(2))
  if (command.cmd === 'user') {
    const problem = checkNewPassword(process.env.FMS_NEW_PASSWORD)
    if (problem) throw new Error(problem)
    const result = await addUser(getDb({ max: 1, applicationName: 'fms-user-add' }), {
      username: command.username,
      role: command.role,
      name: command.name,
      title: command.title,
      password: process.env.FMS_NEW_PASSWORD as string,
    })
    const id = command.username.trim().toLowerCase()
    console.info(`Akun ${id} (${command.role}) ${result === 'created' ? 'dibuat' : 'diperbarui'}`)
    return
  }
  if (command.cmd === 'haul') {
    const sql = getDb({ max: 1, applicationName: 'fms-haul-fill' })
    await activateSiteProfile(sql, process.env.FMS_SITE?.trim())
    const r = await sql.begin((tx) =>
      fillHaulData(tx as never, {
        units: masterFiles.units(),
        fleets: masterFiles.fleets(),
        plans: masterFiles.haulPlans(),
      }),
    )
    console.info(`Kelompok hauling diisi: unit=${r.units} fleet=${r.fleets}, plan bulanan baru=${r.plans}`)
    return
  }
  const only = command.only
  const historyDays = Number(process.env.HISTORY_DAYS ?? 30)
  const sql = getDb({ max: 4, applicationName: 'fms-seed' })
  const t0 = performance.now()

  // profil site: env SITE_PROFILE, kalau kosong profil yang tersimpan di DB (seed ulang tidak mengganti profil)
  // database per site: seed profil lain ke database site ini akan menimpa site itu dengan data site lain
  const own = process.env.FMS_SITE?.trim()
  const asked = process.env.SITE_PROFILE?.trim()
  if (own && asked && asked !== own)
    throw new Error(
      `SITE_PROFILE=${asked} tapi database aktif milik site ${own}. Pindah dulu: make site SITE=${asked}.`,
    )
  const profile = await activateSiteProfile(sql, asked || own)
  console.info(`Profil site: ${profile} (${loadSiteConfig().site.name}, ${siteTimeZone()})`)

  const counts = await sql.begin(async (tx) => {
    await truncateAll(tx as never)
    const c = await seedMaster(tx as never, { historyDays })
    // site_setting ikut dikosongkan truncateAll: profil ditulis lagi supaya worker/web/seed berikutnya memakainya
    await saveSiteProfile(tx as never, profile, null)
    return c
  })
  console.info(
    'Master & peta:',
    Object.entries(counts)
      .map(([k, v]) => `${k}=${v}`)
      .join(' '),
  )

  await clearLiveState()

  if (only !== 'master') {
    const t1 = performance.now()
    const seed = Number(process.env.SIM_SEED ?? 42)
    // profil dengan data asli (wbn) memakai histori impor bertanggal asli, profil lain generator statistik
    const imported = hasImportedHistory()
    const h = await sql.begin(async (tx) => ({
      ...(imported
        ? await seedImportedHistory(tx as never, { seed })
        : await seedHistory(tx as never, { days: historyDays, seed })),
      ...(await seedActivity(tx as never, { days: historyDays, seed })),
    }))
    console.info(
      `Histori ${imported ? 'impor data asli' : `${historyDays} hari`} (${((performance.now() - t1) / 1000).toFixed(1)} dtk):`,
      Object.entries(h)
        .map(([k, v]) => `${k}=${v}`)
        .join(' '),
    )
  }
  const days = await refreshStateDaily(sql, new Date())
  // statistik planner untuk data baru; tanpa ini query laporan memakai perkiraan baris yang salah
  await sql`ANALYZE`
  console.info(`Ringkasan status harian: ${days} hari`)
  console.info(`Seed selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} dtk`)
}

main()
  .catch((err) => {
    console.error('Seed gagal:', err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeDb())

/** Data live di Redis ikut dibersihkan supaya simulator & worker mulai dari kondisi seed. */
async function clearLiveState() {
  if (!process.env.REDIS_URL) return
  const redis = createRedis('seed', { maxRetriesPerRequest: 1, retryStrategy: () => null })
  try {
    const liveKeys = await redis.keys('live:*')
    await redis.del(
      STREAMS.telemetryRaw,
      STREAMS.ops,
      KEYS.simState,
      KEYS.simClock,
      KEYS.workerState,
      KEYS.shiftSchedule,
      ...liveKeys,
    )
    // hak akses dan jadwal shift baru dari seed: cache di web dimuat ulang
    await redis.incr(KEYS.accessVersion)
    await redis.incr(KEYS.shiftScheduleVersion)
    console.info('State live di Redis dibersihkan. Restart `make dev` kalau sedang jalan.')
  } catch (err) {
    console.warn('Redis tidak bisa dibersihkan (lewati):', err instanceof Error ? err.message : err)
  } finally {
    redis.disconnect()
  }
}
