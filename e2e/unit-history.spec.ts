import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'

// Riwayat unit (Peta Live > detail unit > Riwayat): rentang Hari ini / Kemarin / N hari, kartu ringkasan penuh satu baris.
const { password_demo: PASSWORD } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

test('riwayat unit: filter Kemarin dan kartu ringkasan mengisi penuh', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username').fill('dispatcher')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page).toHaveURL(/\/live/)
  await page
    .getByRole('region', { name: 'Armada' })
    .getByRole('button', { name: /DT-103/ })
    .click()
  await page.getByRole('button', { name: 'Riwayat' }).click()
  const dialog = page.getByRole('dialog', { name: 'Riwayat DT-103' })
  await expect(dialog.getByText('Status per hari')).toBeVisible()

  const kemarin = page.waitForResponse((r) => r.url().includes('/history?days=1&offset=1') && r.ok())
  await dialog.getByRole('button', { name: 'Kemarin' }).click()
  await kemarin
  await expect(dialog.getByRole('button', { name: 'Kemarin' })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByText(/per jam operasi/)).toBeVisible()
  // satu baris tanggal saja (kemarin)
  await expect(dialog.getByText(/kali$/).first()).toBeVisible()

  // kartu terakhir di baris pertama menempel ke tepi kanan grid (tidak ada ruang kosong)
  const gap = await dialog
    .locator('div.grid')
    .first()
    .evaluate((g) => {
      const box = g.getBoundingClientRect()
      const cards = [...g.children].map((c) => c.getBoundingClientRect())
      const firstRow = cards.filter((c) => Math.abs(c.top - (cards[0]?.top ?? 0)) < 2)
      return box.right - Math.max(...firstRow.map((c) => c.right))
    })
  expect(gap).toBeLessThan(2)
})
