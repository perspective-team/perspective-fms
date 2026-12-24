/**
 * `pnpm seed`: kosongkan tabel lalu isi ulang master, peta, dan (nanti) histori. Aman diulang.
 *   --only=master   hanya master + peta
 * Site yang di-seed = `FMS_SITE`. `SITE_PROFILE` boleh kosong, kalau diisi harus sama dengan site itu.
 * Akun dan role ada di schema core: seed cuma menambah akun demo yang belum ada, tidak menimpa.
 * `REDIS_URL` kosong = data live di Redis tidak disentuh (seed site yang tidak sedang aktif).
 * Tahap dicetak ke stdout (`Master & peta:`, `Histori`); worker membacanya untuk progres ganti profil.
 * `pnpm --filter @fms/db user --username=.. --role=.. --name=..`: buat/perbarui satu akun tanpa
 *   mengosongkan apa pun (password dari env FMS_NEW_PASSWORD). Cara pakai lengkap: ./args.ts.
 */

import { siteTimeZone } from '@fms/domain'
import { KEYS, STREAMS } from '@fms/shared'
import { loadRootEnv, loadSiteConfig } from '@fms/shared/config'
import { masterFiles } from '@fms/shared/master'
import { createRedis } from '@fms/shared/redis'
import { activateSiteProfile, saveSiteProfile } from '../repo/site-profile'
import { refreshStateDaily } from '../repo/state-daily'
import { closeAllDb, coreDb, siteDb } from '../site-db'
import { seedAccounts } from './accounts'
import { seedActivity } from './activity'
import { parseSeedCommand } from './args'
import { seedHistory } from './history'
import { hasImportedHistory, seedImportedHistory } from './import'
import { seedMaster, truncateAll } from './master'
import { addUser, checkNewPassword, isGlobalRole } from './user'

loadRootEnv()

async function main() {
  // paling awal, sebelum konek DB: argumen salah tidak boleh jatuh ke seed penuh
  const command = parseSeedCommand(process.argv.slice(2))
  const site = (command.cmd === 'user' && command.site) || process.env.FMS_SITE?.trim()
  if (!site) throw new Error('FMS_SITE belum diisi di .env. Jalankan `make infra`.')
  if (command.cmd === 'user') {
    const problem = checkNewPassword(process.env.FMS_NEW_PASSWORD)
    if (problem) throw new Error(problem)
    const result = await addUser(coreDb({ max: 1, applicationName: 'fms-user-add' }), site, {
      username: command.username,
      role: command.role,
      name: command.name,
      title: command.title,
      password: process.env.FMS_NEW_PASSWORD as string,
      same: command.same,
    })
    const id = command.username.trim().toLowerCase()
    const scope = isGlobalRole(command.role) ? 'semua site' : `site ${site}`
    console.info(`Akun ${id} (${command.role}, ${scope}) ${result === 'created' ? 'dibuat' : 'diperbarui'}`)
    return
  }
  const only = command.only
  const historyDays = Number(process.env.HISTORY_DAYS ?? 30)
  const sql = siteDb(site, { max: 4, applicationName: 'fms-seed' })
  const t0 = performance.now()

  // seed profil lain ke schema site ini akan menimpa site itu dengan data site lain
  const asked = process.env.SITE_PROFILE?.trim()
  if (asked && asked !== site)
    throw new Error(
      `SITE_PROFILE=${asked} tapi database aktif milik site ${site}. Pindah dulu: make site SITE=${asked}.`,
    )
  const profile = await activateSiteProfile(sql, site)
  console.info(`Profil site: ${profile} (${loadSiteConfig().site.name}, ${siteTimeZone()})`)

  // di luar transaksi seed: baris site merujuk akun ini lewat koneksi lain, jadi harus sudah commit
  const accounts = await seedAccounts(
    coreDb({ max: 1, applicationName: 'fms-seed' }),
    site,
    masterFiles.users(),
    process.env,
  )
  console.info(`Akun baru: ${accounts.created}`)
  for (const s of accounts.skipped) {
    console.info(
      `Akun ${s.username} dilewati: ${s.reason}. Isi lalu make seed lagi, atau pakai make user-add.`,
    )
  }

  const counts = await sql.begin(async (tx) => {
    await truncateAll(tx as never)
    const c = await seedMaster(tx as never, { historyDays })
    // site_setting ikut dikosongkan truncateAll: profil ditulis lagi supaya worker/web/seed berikutnya memakainya
    await saveSiteProfile(tx as never, profile, null, true)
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
  // paling akhir: histori di transaksi terpisah, jadi seed yang gagal di sana tetap bertanda belum selesai
  await saveSiteProfile(sql, profile, null)
  console.info(`Ringkasan status harian: ${days} hari`)
  console.info(`Seed selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} dtk`)
}

main()
  .catch((err) => {
    console.error('Seed gagal:', err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeAllDb())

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
