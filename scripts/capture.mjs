// `make capture`: ambil semua screenshot docs/08-demo-script.md bagian 3 ke output/screenshots/.
// Butuh app jalan (make dev atau make up) dan Demo Panel aktif. Skenario dijalankan lewat API demo (jalur asli),
// simulasi dijeda saat memotret halaman laporan supaya angka tidak bergeser, lalu dilanjutkan lagi.
// Variabel: BASE_URL (default http://localhost:3200), FMS_SITE (default bka, `make` membuangnya: FMS_SITE=mbma pnpm capture), ONLY=01,05 untuk memotret sebagian.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'

const ENV_PATH = resolve(import.meta.dirname, '../.env')
// tidak menimpa variabel dari shell
if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH)
const BASE = process.env.BASE_URL ?? 'http://localhost:3200'
const SITE = process.env.FMS_SITE || 'bka'
const SITE_BASE = `${BASE}/${SITE}`
const OUT = resolve(import.meta.dirname, '../output/screenshots')
const ONLY = process.env.ONLY?.split(',')
const users = JSON.parse(readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'))
const PASSWORD = users.password_demo
const TABLET_UNIT = 'DT-103' // dipakai SCN-02 (overspeed), jadi peringatan overspeed muncul di tablet ini
const PIN = '1234'

const want = (id) => !ONLY || ONLY.some((o) => id.startsWith(o))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const done = []
const failed = []

async function shot(page, id, name) {
  if (!want(id)) return
  const path = resolve(OUT, `${id}-${name}.png`)
  await page.screenshot({ path })
  done.push(`${id}-${name}.png`)
  console.info(`ok   ${id}-${name}.png`)
}

async function step(id, fn) {
  if (!want(id)) return
  try {
    await fn()
  } catch (e) {
    failed.push(id)
    console.error(`gagal ${id}: ${String(e).split('\n')[0]}`)
  }
}

async function controlRoom(viewport = { width: 1920, height: 1080 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const res = await ctx.request.post(`${BASE}/api/auth/login`, {
    data: { username: 'dispatcher', password: PASSWORD },
  })
  if (!res.ok())
    throw new Error(`Login dispatcher gagal (${res.status()}). App sudah jalan dan sudah di-seed?`)
  return ctx
}

const api = (ctx, path, data) => ctx.request.post(`${SITE_BASE}${path}`, data ? { data } : undefined)

/** Tunggu peta selesai memuat (canvas MapLibre ada) lalu beri waktu tile & ikon tergambar. */
async function settle(page, ms = 4000) {
  await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 30_000 }).catch(() => {})
  await sleep(ms)
}

const cr = await controlRoom()
try {
  await api(cr, '/api/demo/speed', { paused: false, speed: 1 })
  await api(cr, '/api/demo/reset')
  await sleep(4000)
  const page = await cr.newPage()

  await step('01', async () => {
    await page.goto(`${SITE_BASE}/live?capture=1`)
    await settle(page, 8000)
    await shot(page, '01', 'live-map')
  })

  await step('02', async () => {
    if (!page.url().includes('/live')) await page.goto(`${SITE_BASE}/live?capture=1`)
    await settle(page)
    await page
      .getByRole('region', { name: 'Armada' })
      .getByRole('button', { name: /DT-204/ })
      .first()
      .click()
    await sleep(3500)
    await shot(page, '02', 'live-unit-detail')
  })

  await step('03', async () => {
    if (!page.url().includes('/live')) await page.goto(`${SITE_BASE}/live?capture=1`)
    await settle(page)
    await api(cr, '/api/demo/scenarios/SCN-01/run')
    await page
      .getByText(/DT-204 breakdown/)
      .first()
      .waitFor({ timeout: 120_000 })
    await sleep(2500)
    await shot(page, '03', 'breakdown-alert')
  })

  await step('04', async () => {
    await api(cr, '/api/demo/scenarios/SCN-05/run')
    await page.goto(`${SITE_BASE}/dispatch?capture=1`)
    await page.getByRole('button', { name: 'Setujui saran' }).first().waitFor({ timeout: 120_000 })
    await sleep(2000)
    await shot(page, '04', 'dispatch-suggestion')
  })

  // halaman laporan: simulasi dijeda supaya angka tidak berubah di tengah pemotretan
  await api(cr, '/api/demo/speed', { paused: true })
  for (const [id, name, path] of [
    ['05', 'overview', '/overview'],
    ['06', 'production', '/production'],
    ['07', 'fuel', '/fuel'],
    ['08', 'safety', '/safety'],
  ]) {
    await step(id, async () => {
      await page.goto(`${SITE_BASE}${path}?capture=1`)
      await page.locator('canvas').first().waitFor({ timeout: 30_000 })
      await sleep(3500)
      await shot(page, id, name)
    })
  }

  await step('18', async () => {
    await page.goto(`${SITE_BASE}/attendance?capture=1`)
    await page.getByRole('table').first().waitFor({ timeout: 30_000 })
    await sleep(1500)
    await shot(page, '18', 'attendance')
  })

  await step('14', async () => {
    await page.goto(`${SITE_BASE}/chat?capture=1`)
    const list = page.getByRole('complementary', { name: 'Percakapan' }).getByRole('button')
    await list.first().waitFor({ timeout: 30_000 })
    // percakapan unit pertama (bukan broadcast) supaya terlihat chat dua arah
    const unit = list.filter({ hasNotText: /Broadcast/ }).first()
    await ((await unit.count()) ? unit : list.first()).click()
    await sleep(2500)
    await shot(page, '14', 'chat')
  })

  await step('09', async () => {
    const ctx = await controlRoom({ width: 1440, height: 900 })
    const p = await ctx.newPage()
    await p.emulateMedia({ media: 'print' })
    await p.goto(`${SITE_BASE}/reports?capture=1`)
    await p.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    await p.addStyleTag({ content: 'body { padding: 40px 48px !important; }' })
    await p.getByRole('table').first().waitFor({ timeout: 30_000 })
    await sleep(2000)
    await shot(p, '09', 'report-light')
    await ctx.close()
  })
  await api(cr, '/api/demo/speed', { paused: false })

  // ---------------------------------------------------------------- tablet
  if (['10', '11', '12', '13', '15', '16', '17'].some(want)) {
    const tctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    await tctx.addInitScript((key) => {
      const t = sessionStorage.getItem('capture.theme') ?? 'light'
      localStorage.setItem(key, t)
    }, `fms.tablet.theme:${SITE}`)
    const t = await tctx.newPage()
    try {
      await t.goto(`${SITE_BASE}/tablet?capture=1`)
      await t.getByRole('button', { name: new RegExp(TABLET_UNIT) }).click()
      await t
        .getByRole('button', { name: /Operator unit ini/ })
        .first()
        .click()
      for (const d of PIN) await t.getByRole('button', { name: d, exact: true }).click()
      await t.getByRole('button', { name: 'Semua aman' }).click()
      // HM awal: pakai HM terakhir unit (dibulatkan ke atas) supaya lolos cek "HM tidak boleh mundur"
      const lastHm = await t.evaluate(async (url) => {
        const r = await fetch(url)
        return r.ok ? ((await r.json()).data?.p2h?.lastHm ?? 0) : 0
      }, `${SITE_BASE}/api/tablet/state`)
      const hmStart = Math.ceil(lastHm)
      await t.locator('#p2h-hm').fill(String(hmStart))
      await t.getByRole('button', { name: 'Kirim P2H', exact: true }).click()
      // form Bugar selamat: semua jawaban aman (tanpa alert), centang jujur, kirim
      const fitAnswers = [
        ['Apakah anda tidur 6 jam atau lebih?', 'Ya'],
        ['Apakah anda sedang minum obat?', 'Tidak'],
        ['Apakah anda sedang ada permasalahan?', 'Tidak'],
        ['Apakah anda siap bekerja?', 'Ya'],
      ]
      for (const [q, a] of fitAnswers) {
        await t
          .getByRole('group', { name: q })
          .getByRole('button', { name: a, exact: true })
          .click({ timeout: 30_000 })
      }
      await t.getByLabel('Saya menjawab dengan jujur').check()
      await t.getByRole('button', { name: 'Kirim', exact: true }).click()
      // broadcast lama (misal dari skenario hujan) ditutup supaya layar utama bersih
      const dismiss = async () => {
        const ok = t.getByRole('button', { name: 'Mengerti' }).first()
        for (let i = 0; i < 8 && (await ok.isVisible()); i++) {
          await ok.click().catch(() => {})
          await sleep(300)
        }
      }
      // P2H lolos = Standby S06: kartu Arahan penugasan, lalu Mulai kerja
      await t.getByRole('region', { name: 'Arahan penugasan' }).waitFor({ timeout: 30_000 })
      await settle(t, 4000)
      await dismiss()
      await step('17', () => shot(t, '17', 'tablet-assignment'))
      await t.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
      await settle(t, 6000)
      await dismiss()

      await step('10', () => shot(t, '10', 'tablet-day'))

      await step('12', async () => {
        await t.getByRole('button', { name: /^Laporan Event/ }).click()
        await sleep(1200)
        await shot(t, '12', 'tablet-breakdown')
        await t.getByRole('button', { name: 'Tutup' }).click()
      })

      await step('11', async () => {
        await t.evaluate(() => sessionStorage.setItem('capture.theme', 'dark'))
        await t.reload()
        await settle(t, 6000)
        await dismiss()
        await shot(t, '11', 'tablet-night')
      })

      await step('13', async () => {
        await t.evaluate(() => sessionStorage.setItem('capture.theme', 'light'))
        await t.reload()
        await settle(t, 6000)
        await dismiss()
        await api(cr, '/api/demo/scenarios/SCN-02/run')
        await t.waitForSelector('[class*="ring-st-breakdown"]', { timeout: 60_000 })
        await dismiss()
        await sleep(800)
        await shot(t, '13', 'tablet-overspeed')
      })

      // modal pesan dispatcher (tengah) lewat jalur chat asli
      await step('16', async () => {
        await sleep(6000) // modal overspeed/zona dari langkah 13 tertutup sendiri dulu (5 detik)
        await api(cr, `/api/conversations/unit:${TABLET_UNIT}/messages`, {
          body: 'Hujan mulai turun di Pit Utara, kurangi kecepatan di jalan angkut.',
        })
        const modal = t.getByRole('dialog', { name: /^Pesan dari/ })
        await modal.getByText('Hujan mulai turun').waitFor({ timeout: 10_000 })
        await sleep(600)
        await shot(t, '16', 'tablet-toast')
        await modal.getByRole('button', { name: 'OK', exact: true }).click()
      })

      // lembar Shift selesai dengan HM akhir terisi (tidak dikirim: tombol Kembali)
      await step('15', async () => {
        await t.getByRole('button', { name: /^Shift selesai/ }).click()
        await t.locator('#shift-end-hm').fill(String(hmStart))
        await sleep(800)
        await shot(t, '15', 'tablet-shift-end')
        await t.getByRole('button', { name: 'Kembali' }).click()
      })
    } finally {
      await tctx.request.post(`${SITE_BASE}/api/tablet/logout`).catch(() => {})
      await tctx.close()
    }
  }
} finally {
  await api(cr, '/api/demo/speed', { paused: false }).catch(() => {})
  await api(cr, '/api/demo/reset').catch(() => {})
  await cr.close()
  await browser.close()
}

console.info(`\n${done.length} screenshot di ${OUT}${failed.length ? `, gagal: ${failed.join(', ')}` : ''}`)
if (failed.length) process.exit(1)
