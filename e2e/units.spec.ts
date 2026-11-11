import { expect, type Page, test } from '@playwright/test'
import { login } from './helpers'

// Halaman daftar unit: saringan, kotak status, urutan beku, export, kolom ikut hak akses.
const rows = (page: Page) => page.locator('tbody tr')

async function openUnits(page: Page, user = 'dispatcher') {
  await login(page, user)
  await page.goto('/units')
  await expect(rows(page)).toHaveCount(38, { timeout: 30_000 })
}

test('daftar unit: 38 baris, cari, chip, buka detail', async ({ page }) => {
  await openUnits(page)
  const search = page.getByRole('searchbox', { name: 'Cari kode unit atau operator' })
  await search.fill('DT-10')
  await expect(rows(page)).toHaveCount(7)
  await search.fill('')

  await page.getByRole('button', { name: 'Excavator', exact: true }).click()
  await expect(rows(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Support', exact: true }).click()
  await expect(rows(page)).toHaveCount(7)
  await page.getByRole('button', { name: 'Semua', exact: true }).click()
  await expect(rows(page)).toHaveCount(38)

  const box = page
    .getByRole('group', { name: 'Jumlah unit per status' })
    .getByRole('button', { name: /Operasi/ })
  const n = Number((await box.locator('[data-count]').textContent())?.replace(/\D/g, ''))
  await box.click()
  await expect(box).toHaveAttribute('aria-pressed', 'true')
  await expect(rows(page)).toHaveCount(n)
  await box.click()
  await expect(rows(page)).toHaveCount(38)

  await search.fill('zzz')
  await expect(page.getByText('Tidak ada unit yang cocok')).toBeVisible()
  await page.getByRole('button', { name: 'Hapus saringan' }).click()
  await expect(rows(page)).toHaveCount(38)

  await page.getByRole('link', { name: 'DT-103' }).click()
  await expect(page).toHaveURL(/\/units\/DT-103$/)
})

test('urutan beku', async ({ page }) => {
  await openUnits(page)
  const hm = page.getByRole('columnheader', { name: 'HM' })
  await hm.getByRole('button').click()
  await expect(hm).toHaveAttribute('aria-sort', 'ascending')
  const top = () => rows(page).locator('th').allTextContents()
  const before = (await top()).slice(0, 10)
  await page.waitForTimeout(10_000)
  expect((await top()).slice(0, 10)).toEqual(before)
})

test('export', async ({ page }) => {
  await openUnits(page)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  expect((await download).suggestedFilename()).toMatch(/^unit-\d{4}-\d{2}-\d{2}-(DS|NS)\.xlsx$/)
})

test('detail: kolom kiri, tab, peta mini ke Peta Live', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/units/DT-103')
  await expect(page.getByRole('heading', { name: 'DT-103', level: 1 })).toBeVisible()
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveText(['Kinerja', 'Fuel', 'Keselamatan', 'Perawatan', 'Riwayat'])

  const yesterday = page.getByRole('button', { name: 'Kemarin', exact: true })
  await yesterday.click()
  await expect(page).toHaveURL(/period=yesterday/)
  await expect(yesterday).toHaveAttribute('aria-pressed', 'true')

  const mini = page.getByRole('link', { name: 'Buka DT-103 di Peta Live' })
  await expect(mini).toHaveAttribute('href', '/live?unit=DT-103')
  await mini.click()
  await expect(page.getByRole('region', { name: 'Detail DT-103' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Mengikuti' })).toHaveAttribute('aria-pressed', 'true')
})

test('unit tidak ada', async ({ page }) => {
  await login(page, 'dispatcher')
  for (const path of ['/units/XX-999', '/units/xx-1']) {
    await page.goto(path)
    await expect(page.getByText('Unit tidak ditemukan')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Kembali ke daftar unit' })).toHaveAttribute('href', '/units')
  }
  await expect(page).toHaveTitle(/^Unit tidak ditemukan/)
})

test('tab ikut hak akses', async ({ page }) => {
  await login(page, 'maintenance')
  await page.goto('/units/DT-103?tab=kinerja')
  await expect(page.getByRole('tab')).toHaveText(['Fuel', 'Perawatan', 'Riwayat'])
  await expect(page.getByRole('tab', { name: 'Fuel' })).toHaveAttribute('aria-selected', 'true')
  expect((await page.request.get('/api/units/DT-103/performance?period=shift')).status()).toBe(403)
  expect((await page.request.get('/api/units/DT-103/fuel?period=foo')).status()).toBe(400)
  expect((await page.request.get('/api/units/DT-999/fuel')).status()).toBe(404)
})

test('tab kinerja dan fuel tampil tanpa error', async ({ page }) => {
  await login(page, 'dispatcher')
  const panel = page.getByRole('tabpanel')
  await page.goto('/units/DT-103?tab=kinerja&period=7d')
  await expect(panel.getByText('PA', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByText('Rit/jam')).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Fuel' }).click()
  await expect(panel.getByText('L/jam', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.goto('/units/EX-01?tab=kinerja')
  await expect(panel.getByText('PA', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Antri muat')).toHaveCount(0)
})

test('tab keselamatan dan perawatan tampil tanpa error', async ({ page }) => {
  await login(page, 'dispatcher')
  const panel = page.getByRole('tabpanel')
  await page.goto('/units/DT-103?tab=keselamatan&period=30d')
  await expect(panel.getByText('Overspeed', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Perawatan' }).click()
  await expect(panel.getByText('MTBF', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(
    panel.getByRole('columnheader', { name: 'HMBD' }).or(panel.getByText('Belum ada breakdown')).first(),
  ).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('kolom ikut hak akses', async ({ page }) => {
  await openUnits(page, 'maintenance')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
  await page.context().clearCookies()
  await openUnits(page, 'safety')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
})
