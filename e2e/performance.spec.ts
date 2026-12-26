import { expect, test } from '@playwright/test'
import { login, s } from './helpers'

// Tab hauling internal/eksternal cuma di site yang membagi hauling (mbma). Butuh mbma yang sudah di-seed atau
// `make haul-fill SITE=mbma`, dan akun dispatcher di dua site.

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

test('site tanpa kelompok hauling: tanpa tab, pareto tetap ada', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s('/performance'))
  await expect(page.getByText('Pareto kendala').first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('tab')).toHaveCount(0)
})
