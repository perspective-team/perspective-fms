import { expect, test } from '@playwright/test'
import { login } from './helpers'

// Site Monitoring (baca saja) dan Site Editor (kunci site_editor).

type MapLike = {
  project: (p: [number, number]) => { x: number; y: number }
  querySourceFeatures: (
    s: string,
  ) => { geometry: { coordinates: [number, number] }; properties: { role?: string } }[]
}

test('dispatcher: /site mode lihat, tombol ke editor', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site')
  await expect(page.getByRole('heading', { name: 'Site Monitoring' })).toBeVisible()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toHaveCount(0)
  await expect(page.getByRole('switch')).toHaveCount(0)
  await page.getByRole('button', { name: /^Area Front EX-01/ }).click()
  await expect(page.getByRole('heading', { name: 'Area Front EX-01' })).toBeVisible()
  await expect(page.getByLabel('Nama')).toHaveCount(0)
  // mode lihat: Esc dan klik peta tidak membuka editor
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Ubah bentuk' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Rute' }).click()
  await expect(page.getByRole('button', { name: 'Rute baru' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Buka Site Editor' }).click()
  await expect(page).toHaveURL(/\/site\/editor$/)
  await expect(page.getByRole('heading', { name: 'Site Editor' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toBeVisible()
})

test('/geofences dialihkan ke /site', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/geofences?x=1')
  await expect(page).toHaveURL(/\/site$/)
})

test('role tanpa site_editor: halaman dialihkan, API ubah ditolak', async ({ page }) => {
  await login(page, 'safety')
  await page.goto('/site/editor')
  await expect(page).not.toHaveURL(/\/site\/editor/)
  const r = await page.request.post('/api/site/routes/preview', { data: { from: 'N01', to: 'N02', via: [] } })
  expect(r.status()).toBe(403)
  const g = await page.request.post('/api/site/geofences', { data: {} })
  expect(g.status()).toBe(403)
  const d = await page.request.delete('/api/site/geofences/GF-LZ-01')
  expect(d.status()).toBe(403)
})

test('editor: seret sudut kotak mengubah ukuran polygon (tanpa simpan)', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await page.getByRole('button', { name: /^Area Front EX-01/ }).click()
  await page.getByRole('button', { name: 'Ubah bentuk' }).click()
  const luas = page.getByText(/luas [\d.,]+ ha/)
  await expect(luas).toBeVisible()
  const before = await luas.textContent()
  await page.waitForTimeout(800) // tunggu animasi zoom ke geofence selesai
  const corner = await page.evaluate(() => {
    const m = (window as unknown as { __fmsMap: MapLike }).__fmsMap
    const f = m.querySourceFeatures('draft').find((x) => x.properties.role === 'corner')
    return f ? m.project(f.geometry.coordinates) : null
  })
  expect(corner).not.toBeNull()
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox()
  if (!corner || !box) return
  await page.mouse.move(box.x + corner.x, box.y + corner.y)
  await page.mouse.down()
  await page.mouse.move(box.x + corner.x - 60, box.y + corner.y + 60, { steps: 8 })
  await page.mouse.up()
  await expect(luas).not.toHaveText(before ?? '')
  await page.getByRole('button', { name: 'Batal' }).click()
})

test('Site Editor: grup Destination dan kotak terkunci', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  const group = page.getByRole('region', { name: 'Destination' })
  await expect(group).toBeVisible()
  await group.getByRole('button', { name: /^Destination Area Front EX-01/ }).click()
  await expect(page.getByLabel('Tipe')).toBeDisabled()
  await expect(page.getByText('Area kerja: Area Front EX-01')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hapus' })).toHaveCount(0)
  await expect(page.getByLabel('Material')).toHaveCount(0)
})

test('Site Editor: area front punya tombol buat ulang, label Processor', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await page.getByRole('button', { name: /^Area Front EX-01/ }).click()
  await expect(page.getByRole('button', { name: 'Buat ulang dari jalan masuk' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Processor' })).toBeVisible()
  // opsi destination tidak ada di pilihan tipe geofence lain
  await expect(page.getByLabel('Tipe').locator('option[value="destination"]')).toHaveCount(0)
})

test('Site Editor: buat ulang kotak destination dari jalan masuk (konfirmasi)', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await page.getByRole('button', { name: /^Area Front EX-01/ }).click()
  page.once('dialog', (d) => void d.accept())
  const res = page.waitForResponse((r) => r.url().endsWith('/api/site/geofences/GF-LZ-01/destination'))
  await page.getByRole('button', { name: 'Buat ulang dari jalan masuk' }).click()
  expect((await res).status()).toBe(200)
  await expect(page.getByText('GF-DS-LZ-01 dibuat ulang dari jalan masuk')).toBeVisible()
})

const trailCount = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __fmsMap?: { querySourceFeatures: (s: string) => unknown[] } }).__fmsMap
    return m?.querySourceFeatures('trail').length ?? 0
  })

test('Site Editor: Jejak 24 jam menampilkan jejak hauler, Mati mengosongkan', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  const jejak = page.getByLabel('Jejak', { exact: true })
  await expect(jejak).toHaveValue('0')
  await jejak.selectOption('24')
  await expect(page.getByText('tipis = jarang dilewati, tebal = sering')).toBeVisible()
  await expect.poll(() => trailCount(page)).toBeGreaterThan(0)
  // jejak di bawah nama jalan, patok KM, dan geofence (label tidak tertutup)
  const order = await page.evaluate(() => {
    const ids = (window as unknown as { __fmsMap: { getStyle: () => { layers: { id: string }[] } } }).__fmsMap
      .getStyle()
      .layers.map((l) => l.id)
    return ['trail', 'road-name', 'km-post', 'ed-gf-fill'].map((id) => ids.indexOf(id))
  })
  expect(order[0]).toBeGreaterThanOrEqual(0)
  expect(order[0]).toBeLessThan(Math.min(...order.slice(1)))
  await page.getByLabel('Fleet jejak').selectOption('F1')
  await expect(page.getByText('tipis = jarang dilewati, tebal = sering')).toBeVisible()
  await jejak.selectOption('0')
  await expect.poll(() => trailCount(page)).toBe(0)
  // jendela lain ditolak; /site (mode lihat) tanpa toolbar jejak
  expect((await page.request.get('/api/site/trail?hours=2')).status()).toBe(400)
  await page.goto('/site')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await expect(page.getByLabel('Jejak', { exact: true })).toHaveCount(0)
})

test('Jejak: role tanpa site_editor ditolak API', async ({ page }) => {
  await login(page, 'safety')
  expect((await page.request.get('/api/site/trail?hours=1')).status()).toBe(403)
})

test('Site Monitoring: kotak destination tampil di peta, tanpa tombol', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site')
  await expect(page.getByRole('region', { name: 'Destination' })).toBeVisible()
  await page.getByRole('button', { name: /^Area Front EX-01/ }).click()
  await expect(page.getByRole('button', { name: 'Buat ulang dari jalan masuk' })).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const m = (
          window as unknown as {
            __fmsMap?: { querySourceFeatures: (s: string) => { properties: { type?: string } }[] }
          }
        ).__fmsMap
        return (
          m?.querySourceFeatures('geofences').filter((f) => f.properties.type === 'destination').length ?? 0
        )
      }),
    )
    .toBeGreaterThan(0)
})
