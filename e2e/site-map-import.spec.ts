import { resolve } from 'node:path'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { login } from './helpers'

// Site Editor > Peta: upload GeoPDF jadi peta dasar (butuh mapconv jalan, `make up`), pakai, DXF desain pit,
// kembali ke peta bawaan, PDF tanpa koordinat gagal dengan pesan jelas.

const FIX = resolve(import.meta.dirname, 'fixtures/maps')
const PREFIX = 'E2E '
const DESIGN = 'design-sample'

type Row = { id: string; name: string; isActive?: boolean }

/** Hapus sisa tes sebelumnya lewat API: peta dasar berawalan E2E (dinonaktifkan dulu) dan overlay contoh. */
async function cleanup(request: APIRequestContext) {
  const basemaps = ((await (await request.get('/api/site/basemaps')).json()).data ?? []) as Row[]
  for (const b of basemaps.filter((x) => x.name.startsWith(PREFIX))) {
    if (b.isActive) await request.post(`/api/site/basemaps/${b.id}/deactivate`)
    await request.delete(`/api/site/basemaps/${b.id}`)
  }
  const overlays = ((await (await request.get('/api/site/overlays')).json()).data ?? []) as Row[]
  for (const o of overlays.filter((x) => x.name === DESIGN))
    await request.delete(`/api/site/overlays/${o.id}`)
}

async function openMapTab(page: Page) {
  await page.goto('/site/editor')
  await page.getByRole('tab', { name: 'Peta' }).click()
  await expect(page.getByRole('heading', { name: 'Peta dasar' })).toBeVisible()
}

async function uploadBasemap(page: Page, name: string, file: string) {
  await page.getByLabel('Nama peta').fill(name)
  await page.getByLabel('Upload peta (PDF/GeoTIFF)').setInputFiles(resolve(FIX, file))
  return page.getByRole('list', { name: 'Daftar peta dasar' }).getByRole('listitem').filter({ hasText: name })
}

test.beforeEach(async ({ page }) => {
  await login(page, 'dispatcher')
  await cleanup(page.request)
})

test.afterEach(async ({ page }) => {
  await cleanup(page.request)
})

test('upload GeoPDF, pakai, desain pit DXF, kembali ke peta bawaan', async ({ page }) => {
  await openMapTab(page)
  const row = await uploadBasemap(page, `${PREFIX}BKA`, 'test-bka.pdf')
  await expect(row).toContainText('Siap', { timeout: 120_000 })
  // Lihat = pratinjau di peta editor saja (tile dimuat), peta aktif belum berubah
  const previewTile = page.waitForResponse((r) => r.url().includes('/api/map/tiles/') && r.status() === 200, {
    timeout: 30_000,
  })
  await row.getByRole('button', { name: `Lihat ${PREFIX}BKA` }).click()
  await previewTile
  await expect(row).toContainText('Dilihat')
  await expect(row).not.toContainText('Aktif')
  await row.getByRole('button', { name: `Tutup pratinjau ${PREFIX}BKA` }).click()
  await expect(row).not.toContainText('Dilihat')
  // peta di luar site minta konfirmasi dulu
  const outside = await row.getByText('Di luar area site sekarang').isVisible()
  await row.getByRole('button', { name: `Pakai ${PREFIX}BKA` }).click()
  if (outside) {
    const dialog = page.getByRole('alertdialog', { name: 'Pakai peta di luar area site?' })
    await expect(dialog).toContainText('Unit, jalan, dan geofence tetap di lokasi lama')
    await dialog.getByRole('button', { name: 'Pakai', exact: true }).click()
  }
  await expect(row).toContainText('Aktif')
  await expect(page.getByRole('button', { name: 'Kembali ke peta bawaan' })).toBeVisible()

  // Peta Live memuat tile peta upload
  const tile = page.waitForResponse((r) => r.url().includes('/api/map/tiles/') && r.status() === 200, {
    timeout: 60_000,
  })
  await page.goto('/live')
  await tile

  // DXF desain pit zona 50S: pratinjau, simpan, lapisan Desain pit ada
  await openMapTab(page)
  await page.getByLabel('Upload DXF').setInputFiles(resolve(FIX, 'design-sample.dxf'))
  // zona awal ikut lokasi site (Bukit Arang = 50S), tiap pilihan menyebut wilayahnya
  await expect(page.getByLabel('Zona UTM')).toHaveValue('32750')
  await expect(page.getByLabel('Zona UTM').locator('option:checked')).toHaveText(
    'UTM 50S: Kaltim selatan, Kalsel, Kalteng timur (EPSG:32750)',
  )
  // zona salah (52S): peringatan + tombol pindah ke zona yang benar, lalu pratinjau ulang otomatis
  await page.getByLabel('Zona UTM').selectOption('32752')
  await page.getByRole('button', { name: 'Pratinjau' }).click()
  await expect(page.getByText('posisinya ditandai kotak merah di peta')).toBeVisible()
  await page.getByRole('button', { name: 'Pakai UTM 50S' }).click()
  await expect(page.getByLabel('Zona UTM')).toHaveValue('32750')
  await expect(page.getByText('posisinya ditandai kotak merah di peta')).toHaveCount(0)
  await expect(page.getByText('6 garis, 5 titik', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  const saved = page.getByRole('region', { name: 'Desain pit tersimpan' })
  await expect(saved.getByRole('listitem').filter({ hasText: DESIGN })).toBeVisible()
  await expect(saved.getByRole('switch', { name: `Tampilkan ${DESIGN}` })).toBeChecked()
  const strip = page.getByRole('button', { name: 'Lapisan & legenda' })
  if (await strip.isVisible().catch(() => false)) await strip.click()
  await expect(
    page.getByRole('group', { name: 'Lapisan peta' }).getByRole('switch', { name: 'Desain pit' }),
  ).toBeVisible()

  // kembali ke peta bawaan: API tanpa peta dasar, Peta Live tidak meminta tile lagi
  await page.getByRole('button', { name: 'Kembali ke peta bawaan' }).click()
  await expect(row).not.toContainText('Aktif')
  await expect(page.getByRole('button', { name: 'Kembali ke peta bawaan' })).toHaveCount(0)
  const map = (await (await page.request.get('/api/site/map')).json()).data as { basemap: unknown }
  expect(map.basemap).toBeNull()
  let tiles = 0
  page.on('request', (r) => {
    if (r.url().includes('/api/map/tiles/')) tiles++
  })
  await page.goto('/live')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await page.waitForTimeout(3_000)
  expect(tiles).toBe(0)
})

test('PDF tanpa koordinat: status Gagal dengan saran', async ({ page }) => {
  await openMapTab(page)
  const row = await uploadBasemap(page, `${PREFIX}tanpa georef`, 'no-georef.pdf')
  await expect(row).toContainText('Gagal', { timeout: 120_000 })
  await expect(row).toContainText('tidak punya koordinat')
  await expect(row.getByRole('button', { name: /^Pakai / })).toHaveCount(0)
})
