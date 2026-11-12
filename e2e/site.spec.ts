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
  await page.getByRole('button', { name: /Area Front EX-01/ }).click()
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
  await page.getByRole('button', { name: /Area Front EX-01/ }).click()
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
