import { expect, type Page, test } from '@playwright/test'
import { INDONESIAN, login, pickOption, s } from './helpers'

// Performance: tab internal/eksternal cuma di site yang membagi hauling (mbma), plan vs aktual 12 bulan per kelompok.
// Butuh site mbma yang sudah di-seed dan akun dispatcher di dua site.

/** Plan di seed = 2026. Tabelnya membuka tahun berjalan, yang kosong sampai plan tahun itu diimport. */
const openSeedYear = (page: Page, label: string) =>
  pickOption(page.getByRole('combobox', { name: label }), '2026')
const year = (group: string) => new RegExp(`^${group}, 20\\d\\d$`)

test('mbma: tab kelompok, tabel 12 bulan, dan muat di layar HP', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, 'dispatcher')
  await page.goto('/mbma/performance')
  const months = page.getByRole('region', { name: 'Plan vs aktual 12 bulan' })
  await openSeedYear(page, 'Tahun plan')
  await expect(months.getByText(year('Hauling internal'))).toBeVisible({ timeout: 60_000 })
  await expect(months.getByText(year('Hauling eksternal'))).toHaveCount(0)
  await expect(months.locator('tbody tr')).toHaveCount(12)

  await page.getByRole('tab', { name: 'Hauling eksternal' }).click()
  await openSeedYear(page, 'Tahun plan')
  await expect(months.getByText(year('Hauling eksternal'))).toBeVisible()
  await expect(page.getByText('Produksi (ton)', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Semua' }).click()
  await openSeedYear(page, 'Tahun plan')
  // Semua menjumlahkan dua kelompok: total diangkut, bukan produksi
  await expect(page.getByText('Total diangkut (ton)', { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Produksi (ton)', { exact: true })).toHaveCount(0)
  await expect(months.locator('tbody tr')).toHaveCount(24)

  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(wide).toBeLessThanOrEqual(0)
})

for (const [path, unit] of [
  ['performance', /L\/ton km/],
  ['production', /\bton\b/],
  ['fuel', /L\/ton km/],
] as const)
  test(`mbma ${path}: pindah tab kelompok tanpa galat`, async ({ page }) => {
    await login(page, 'dispatcher')
    await page.goto(`/mbma/${path}`)
    for (const name of ['Hauling eksternal', 'Semua', 'Hauling internal']) {
      const tab = page.getByRole('tab', { name })
      await tab.click({ timeout: 60_000 })
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText(unit).first()).toBeVisible({ timeout: 30_000 })
    }
    await expect(page.getByRole('button', { name: 'Coba lagi' })).toHaveCount(0)
  })

test('site tanpa kelompok hauling: tanpa tab dan tanpa tabel 12 bulan, pareto tetap ada', async ({
  page,
}) => {
  await login(page, 'dispatcher')
  await page.goto(s('/performance'))
  await expect(page.getByText('Pareto kendala').first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(page.getByText('Plan vs aktual 12 bulan')).toHaveCount(0)
})

test('bahasa Inggris: isi Performance mbma tidak menyisakan bahasa Indonesia', async ({ page, context }) => {
  await login(page, 'dispatcher')
  await context.addCookies([{ name: 'fms_lang', value: 'en', url: page.url() }])
  await page.goto('/mbma/performance')
  const months = page.getByRole('region', { name: 'Plan vs actual, 12 months' })
  await openSeedYear(page, 'Plan year')
  await expect(months.locator('tbody tr')).toHaveCount(12, { timeout: 60_000 })
  // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil
  expect(await months.innerText()).not.toMatch(INDONESIAN)
})
