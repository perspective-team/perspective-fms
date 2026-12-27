import { expect, test } from '@playwright/test'
import { login } from './helpers'

// Assign dari detail unit: Next to dump, baris "Menunggu ...", lalu Batalkan.
// Catatan: dengan simulator jalan, truk yang selesai loading sebelum Batalkan membuat penugasan berlaku duluan.
test('detail dump truck: Assign Next to dump lalu Batalkan', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/units/DT-103')
  await page.getByRole('button', { name: 'Beri penugasan', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Penugasan baru DT-103' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('radio', { name: 'Next to dump' }).check()
  await dialog.getByRole('combobox', { name: 'Dumping point' }).click()
  await page.getByRole('option').first().click()
  await dialog.getByRole('button', { name: 'Kirim penugasan' }).click()
  // penugasan lama yang masih menunggu: konfirmasi ganti
  const replace = page.getByRole('button', { name: 'Ganti', exact: true })
  if (await replace.isVisible().catch(() => false)) await replace.click()
  await expect(page.getByText('Penugasan terkirim ke DT-103')).toBeVisible()

  const pending = page.getByText(/Menunggu selesai loading: dumping ke/)
  await expect(pending).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Batalkan', exact: true }).click()
  await expect(page.getByText('Penugasan dibatalkan')).toBeVisible()
  await expect(pending).toBeHidden({ timeout: 10_000 })
})
