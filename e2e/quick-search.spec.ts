import { expect, type Page, test } from '@playwright/test'
import { login, s } from './helpers'

// Cari cepat (Ctrl/Cmd K): dibuka keyboard atau tombol Cari, Enter/klik membuka hasil, grup ikut hak akses.
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Cari cepat' })
const box = (page: Page) => page.getByRole('combobox', { name: 'Cari cepat' })

test('keyboard: dt-103 lalu Enter membuka detail unit', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s('/live'))
  // jam baru muncul sesudah hydration, sebelum itu pintasan keyboard belum terpasang
  await expect(page.locator('header').getByRole('progressbar', { name: 'Progres shift' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(dialog(page)).toBeVisible()
  await box(page).fill('dt-103')
  const first = page.getByRole('option').first()
  await expect(first).toContainText('DT-103', { timeout: 15_000 })
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await box(page).press('Enter')
  await expect(page).toHaveURL(/\/units\/DT-103$/)
  await expect(dialog(page)).toBeHidden()

  // tanpa strip juga ketemu, Escape menutup
  await page.keyboard.press('ControlOrMeta+k')
  await box(page).fill('dt103')
  await expect(page.getByRole('option').first()).toContainText('DT-103')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
})

test('tombol Cari: klik hasil menu membuka halamannya', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s('/live'))
  await page.getByRole('banner').getByRole('button', { name: /^Cari/ }).click()
  await box(page).fill('produksi')
  await page.getByRole('group', { name: 'Menu' }).getByRole('option').first().click()
  await expect(page).toHaveURL(/\/production/)
})

test('grup ikut hak akses: maintenance tidak melihat operator', async ({ page }) => {
  await login(page, 'maintenance')
  await page.goto(s('/maintenance'))
  // jam baru muncul sesudah hydration, sebelum itu pintasan keyboard belum terpasang
  await expect(page.locator('header').getByRole('progressbar', { name: 'Progres shift' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await box(page).fill('Agus Setiawan')
  await expect(page.getByText('Tidak ada hasil')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('group', { name: 'Operator' })).toHaveCount(0)
})
