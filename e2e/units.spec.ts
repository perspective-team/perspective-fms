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

test('kolom ikut hak akses', async ({ page }) => {
  await openUnits(page, 'maintenance')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
  await page.context().clearCookies()
  await openUnits(page, 'safety')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
})
