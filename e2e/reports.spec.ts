import { expect, test } from '@playwright/test'
import { login } from './helpers'

// Tabel laporan di layar dibatasi 50 baris + "Tampilkan semua"; cetak/PDF tetap semua baris.
test('tabel laporan: 50 baris di layar, semua baris saat cetak', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'Overspeed', exact: true }).click()
  await page.getByRole('button', { name: '30 hari', exact: true }).click()

  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Event overspeed' }) })
  const rows = section.locator('tbody tr')
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  const total = await rows.count()
  test.skip(total <= 50, `butuh > 50 event overspeed di seed 30 hari, ada ${total}`)

  await expect(section.locator('tbody tr:visible')).toHaveCount(50)
  const more = section.getByRole('button', { name: `Tampilkan semua (${total})` })

  await page.emulateMedia({ media: 'print' })
  await expect(section.locator('tbody tr:visible')).toHaveCount(total)
  await expect(more).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  await more.click()
  await expect(section.locator('tbody tr:visible')).toHaveCount(total)
  await section.getByRole('button', { name: 'Tampilkan lebih sedikit' }).click()
  await expect(section.locator('tbody tr:visible')).toHaveCount(50)
})
