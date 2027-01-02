/**
 * `pnpm seed`: kosongkan tabel lalu isi ulang master, peta, dan (nanti) histori. Aman diulang.
 *   --only=master   hanya master + peta
 *   --quick-login=on  nyalakan Masuk cepat (dipakai `make seed` di laptop, tidak di server)
 * Site yang di-seed = `FMS_SITE`. `SITE_PROFILE` boleh kosong, kalau diisi harus sama dengan site itu.
 * Akun dan role ada di schema core: seed cuma menambah akun demo yang belum ada, tidak menimpa.
 * `REDIS_URL` kosong = data live di Redis tidak disentuh, `FMS_REDIS_DB` tidak dibaca.
 * `pnpm --filter @fms/db user --username=.. --role=.. --name=..`: buat/perbarui satu akun tanpa
 *   mengosongkan apa pun (password dari env FMS_NEW_PASSWORD). Cara pakai lengkap: ./args.ts.
 */

import { siteTimeZone } from '@fms/domain'
import { gpsOnlySite, loadRootEnv, loadSiteConfig, processSite } from '@fms/shared/config'
import { masterFiles } from '@fms/shared/master'
import { createRedis } from '@fms/shared/redis'
import { setQuickLogin } from '../repo/core'
import { fillHaulData } from '../repo/haul-plan'
import { saveSetting } from '../repo/settings'
import { activateSiteProfile, saveSiteProfile } from '../repo/site-profile'
import { checkSiteRedis } from '../repo/site-self'
import { refreshStateDaily } from '../repo/state-daily'
import { closeAllDb, coreDb, siteDb } from '../site-db'
import { seedAccounts } from './accounts'
import { seedActivity } from './activity'
import { parseSeedCommand } from './args'
import { insertGpsUnits, parseGpsUnits } from './gps-units'
import { seedHistory } from './history'
import { hasImportedHistory, seedImportedHistory } from './import'
import { clearLiveState } from './live-state'
import { seedMaster, truncateAll } from './master'
import { addUser, checkNewPassword, isGlobalRole } from './user'

loadRootEnv()

async function main() {
  // paling awal, sebelum konek DB: argumen salah tidak boleh jatuh ke seed penuh
  const command = parseSeedCommand(process.argv.slice(2))
  const site = (command.cmd === 'user' && command.site) || process.env.FMS_SITE?.trim()
  if (!site) throw new Error('FMS_SITE belum diisi. Jalankan `make seed SITE=<id>`.')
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
  if (command.cmd === 'haul') {
    const sql = siteDb(site, { max: 1, applicationName: 'fms-haul-fill' })
    await activateSiteProfile(sql, site)
    const r = await sql.begin((tx) =>
      fillHaulData(tx as never, {
        units: masterFiles.units(),
        fleets: masterFiles.fleets(),
        plans: masterFiles.haulPlans(),
      }),
    )
    console.info(
      `Kelompok hauling site ${site} diisi: unit=${r.units} fleet=${r.fleets}, plan bulanan baru=${r.plans}`,
    )
    return
  }
  // sebelum database disentuh: nomor Redis salah tidak boleh ketahuan sesudah tabel dikosongkan
  const redisDb = process.env.REDIS_URL ? processSite().redisDb : null
  const redis =
    redisDb === null
      ? null
      : createRedis('seed', {
          db: redisDb,
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          retryStrategy: () => null,
        })
  const only = command.only
  const historyDays = Number(process.env.HISTORY_DAYS ?? 30)
  const sql = siteDb(site, { max: 4, applicationName: 'fms-seed' })
  const t0 = performance.now()

  // pasangan FMS_SITE dan FMS_REDIS_DB salah: yang dikosongkan data live site lain, bukan site ini
  if (redisDb !== null) await checkSiteRedis(sql, { id: site, redisDb })

  // seed profil lain ke schema site ini akan menimpa site itu dengan data site lain
  const asked = process.env.SITE_PROFILE?.trim()
  if (asked && asked !== site)
    throw new Error(`SITE_PROFILE=${asked} tapi database aktif milik site ${site}. Pakai SITE=${asked}.`)
  const profile = await activateSiteProfile(sql, site)
  console.info(`Profil site: ${profile} (${loadSiteConfig().site.name}, ${siteTimeZone()})`)

  // salah tulis di .env harus ketahuan sebelum tabel dikosongkan
  const gpsUnits = parseGpsUnits(process.env.SEED_GPS_UNITS, site, masterFiles.equipmentModels())

  const gpsOnly = gpsOnlySite(site)
  if (gpsOnly)
    console.info(`Site khusus GPS: ${gpsUnits.length} unit dari SEED_GPS_UNITS, tanpa unit demo dan histori`)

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

  // nama di daftar site ikut profil: site yang dijadikan (atau dikembalikan dari) tes GPS ganti nama
  const core = coreDb({ max: 1, applicationName: 'fms-seed' })
  await core`UPDATE core.site SET name = ${loadSiteConfig().site.name} WHERE id = ${site}`

  if (command.quickLogin) {
    await setQuickLogin(coreDb({ max: 1, applicationName: 'fms-seed' }), true, 'cli')
    console.info('Masuk cepat: menyala')
  }

  const counts = await sql.begin(async (tx) => {
    await truncateAll(tx as never)
    const c = await seedMaster(tx as never, { historyDays, gpsOnly })
    c.gps_unit = await insertGpsUnits(tx as never, gpsUnits)
    // McEasy mengirim sekitar tiap 1 menit: dengan bawaan 60 detik unit bolak-balik offline
    if (gpsOnly) await saveSetting(tx as never, 'rules', { offline: { timeout_s: 180 } }, null)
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

  if (redis) {
    await clearLiveState(redis)
    redis.disconnect()
  }

  if (only !== 'master' && !gpsOnly) {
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
