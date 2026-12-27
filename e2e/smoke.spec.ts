import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { s } from './helpers'

// Alur utama demo (docs/04-architecture.md bagian 12): login, Site Monitor bergerak, SCN-01 breakdown, SCN-05 saran dispatch.
const { password_demo: PASSWORD } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

async function login(page: Page, username = 'dispatcher') {
  await page.goto('/login')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
  // akun demo bisa punya lebih dari satu site: login mendarat di Semua site
  await page.goto(s('/live'))
}

test.beforeAll(async ({ request }) => {
  await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
  await request.post(s('/api/demo/speed'), { data: { paused: false, speed: 1 } })
  await request.post(s('/api/demo/reset'))
})

test.afterAll(async ({ request }) => {
  // konteks request baru, belum login: tanpa ini reset ditolak dan DT-204 tetap breakdown untuk tes berikutnya
  await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
  expect((await request.post(s('/api/demo/reset'))).ok()).toBe(true)
})

test('login sebelum JavaScript siap: tombol mati, password tidak masuk alamat', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false })
  const page = await ctx.newPage()
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeDisabled()
  await expect(page.locator('form')).toHaveAttribute('method', 'post')
  await ctx.close()
})

test('login dengan password salah ditolak', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill('dispatcher')
  await page.getByLabel('Password').fill('salah-banget')
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: /salah/i })).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test('peta live tampil dan unit bergerak', async ({ page }) => {
  await login(page)
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  const fleet = page.getByRole('region', { name: 'Armada' })
  await expect(fleet.getByRole('button', { name: /DT-101/ })).toBeVisible()
  // speed di daftar armada berubah = data live mengalir lewat SSE
  const speeds = async () => (await fleet.getByText(/km\/jam/).allTextContents()).join('|')
  const first = await speeds()
  await expect.poll(speeds, { timeout: 30_000 }).not.toBe(first)
})

type LabelMap = {
  getLayer: (id: string) => unknown
  getLayoutProperty: (id: string, p: string) => unknown
  getSource: (s: string) => { serialize: () => { data?: { features?: unknown[] } } } | undefined
}
const labelMap = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __fmsMap?: LabelMap }).__fmsMap
    return {
      layer: !!m?.getLayer('area-label'),
      visibility: m?.getLayoutProperty('area-label', 'visibility') ?? 'visible',
      // data sumber, bukan tile: querySourceFeatures kosong selama tile belum termuat
      count: m?.getSource('area-labels')?.serialize().data?.features?.length ?? 0,
    }
  })

test('peta live menampilkan nama area, bisa dimatikan dari Layer', async ({ page }) => {
  await login(page)
  await page.waitForFunction(() => Boolean((window as unknown as { __fmsMap?: unknown }).__fmsMap))
  await expect.poll(async () => (await labelMap(page)).count).toBeGreaterThan(0)
  expect(await labelMap(page)).toMatchObject({ layer: true, visibility: 'visible' })
  await page.getByRole('button', { name: 'Layer', exact: true }).click()
  await page.getByLabel('Nama area').click()
  await expect.poll(async () => (await labelMap(page)).visibility).toBe('none')
})

test('SCN-01 memunculkan alert breakdown DT-204', async ({ page }) => {
  await login(page)
  await page.request.post(s('/api/demo/scenarios/SCN-01/run'))
  await expect(page.getByText(/DT-204 breakdown/).first()).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText(/KM 5,0/).first()).toBeVisible()
})

test('SCN-05 saran dispatch bisa disetujui', async ({ page }) => {
  await login(page)
  await page.request.post(s('/api/demo/scenarios/SCN-05/run'))
  await page.goto('/dispatch')
  const approve = page.getByRole('button', { name: 'Setujui saran' }).first()
  await expect(approve).toBeVisible({ timeout: 120_000 })
  await approve.click()
  await expect(approve).toBeHidden({ timeout: 30_000 })
})

test('editor geofence: daftar, peta, dan form terbuka', async ({ page }) => {
  await login(page)
  await page.goto('/site/editor')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  // grup geofence default tertutup: cari dulu (grup terbuka sendiri)
  await page.getByLabel('Cari geofence').fill('Area Front EX-01')
  await page
    .getByRole('button', { name: /^Area Front EX-01/ })
    .first()
    .click()
  await expect(page.getByLabel('Nama')).toHaveValue('Area Front EX-01')
  await page.getByRole('tab', { name: 'Rute' }).click()
  await expect(page.getByRole('button', { name: 'Rute baru' })).toBeVisible()
})

test('pengaturan tampil dengan nilai default', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/settings')
  await expect(page.getByLabel('Toleransi')).toHaveValue('3')
  // satu bagian aturan tampil sekaligus: pindah ke Idle, isian Overspeed tetap di form
  await page
    .getByRole('navigation', { name: 'Bagian aturan alert' })
    .getByRole('button', { name: 'Idle' })
    .click()
  await expect(page.getByLabel('Ambang idle')).toHaveValue('5')
})

test('pengaturan: zona waktu site tampil baca saja, tab Demo membuka Demo Panel', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/settings?tab=general')
  // satu waktu tanpa konversi (meeting 11 Des): tidak ada pilihan zona, cuma zona site profil aktif
  const general = page.getByRole('region', { name: 'Umum' })
  await expect(general).toContainText(/Zona waktu\s*(WIB|WITA|WIT) \(/)
  await expect(general.getByRole('combobox')).toHaveCount(0)
  const tabs = page.getByRole('navigation', { name: 'Bagian pengaturan' })
  // tab Demo cuma ada kalau DEMO_PANEL_ENABLED (mode pitching)
  test.skip((await tabs.getByRole('link', { name: 'Demo' }).count()) === 0, 'Demo Panel tidak aktif')
  await tabs.getByRole('link', { name: 'Demo' }).click()
  await page.getByRole('button', { name: 'Buka Demo Panel' }).click()
  await expect(page.getByRole('complementary', { name: 'Demo Panel' })).toBeVisible()
})

test('bar atas tidak terpotong di layar laptop, tablet, dan HP', async ({ page }) => {
  await login(page)
  const header = page.locator('header').first()
  for (const width of [1920, 1400, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 800 })
    // 12 px = `pr-3` bar atas: tombol akun (paling kanan) tidak boleh masuk ke situ
    await expect
      .poll(async () => {
        const last = await header.getByRole('button').last().boundingBox()
        return last ? Math.round(last.x + last.width) : null
      }, `lebar ${width}`)
      .toBeLessThanOrEqual(width - 12)
  }
})
