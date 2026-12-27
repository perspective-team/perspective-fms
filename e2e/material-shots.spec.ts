import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { s } from './helpers'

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
  await expect(page).not.toHaveURL(/\/login/)
  // akun demo bisa punya lebih dari satu site: login mendarat di Semua site
  await page.goto(s('/live'))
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

  await page.goto('/settings?tab=targets')
  const targets = page.getByRole('region', { name: 'Target produksi' })
  await targets.scrollIntoViewIfNeeded()
  await expect(targets).toBeVisible({ timeout: 30_000 })
  await targets.screenshot({ path: file('settings-targets') })

  // tab Material + dialog (baru sejak fitur material, cuma tag "after")
  await page.goto('/master')
  await page.getByRole('tab', { name: 'Material' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Overburden' })).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: file('master-materials') })
  await page.getByRole('button', { name: 'Tambah material' }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: file('material-dialog-new') })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('row').filter({ hasText: 'Overburden' }).getByRole('button', { name: 'Ubah' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: file('material-dialog-ob') })
})
