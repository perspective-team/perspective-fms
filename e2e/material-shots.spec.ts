import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'

// Tangkapan layar read-only untuk membandingkan tampilan sebelum vs sesudah refactor material.
// Tanpa reset atau skenario demo, jadi data DB tidak berubah. SHOT_TAG=before|after menamai file.
const { password_demo: PASSWORD } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

const SHOT_TAG = process.env.SHOT_TAG ?? 'after'
const DIR = resolve(import.meta.dirname, '../output/screenshots/material')
const file = (name: string) => resolve(DIR, `${name}-${SHOT_TAG}.png`)

test.use({ viewport: { width: 1280, height: 800 } })

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page).toHaveURL(/\/live/)
}

test('tangkapan layar material', async ({ page }) => {
  mkdirSync(DIR, { recursive: true })
  await login(page)

  await expect(page.getByText('/ target').first()).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: file('live') })

  await page.goto('/overview')
  await expect(page.getByText('dari target').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(3000)
  await page.screenshot({ path: file('overview'), fullPage: true })

  await page.goto('/production')
  await page.waitForTimeout(3000)
  await page.screenshot({ path: file('production'), fullPage: true })

  await page.goto('/fuel')
  await page.waitForTimeout(3000)
  await page.screenshot({ path: file('fuel'), fullPage: true })

  await page.goto('/settings')
  const targets = page.getByRole('region', { name: 'Target produksi' })
  await targets.scrollIntoViewIfNeeded()
  await expect(targets).toBeVisible({ timeout: 30_000 })
  await targets.screenshot({ path: file('settings-targets') })
})
