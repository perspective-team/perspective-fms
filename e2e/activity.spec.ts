import { expect, test } from '@playwright/test'
import { DEVELOPER_PASSWORD, login, PASSWORD, s } from './helpers'

// Pengaturan > Log aktivitas: cuma developer, login gagal tercatat, filter + cari + rincian + export.
test('admin tidak bisa membuka log aktivitas', async ({ page }) => {
  await login(page, 'admin', PASSWORD)
  expect((await page.request.get(s('/api/activity'))).status()).toBe(403)
  await page.goto('/activity')
  await expect(page).not.toHaveURL(/\/activity/)
})

test.describe('developer', () => {
  test.skip(!DEVELOPER_PASSWORD, 'Isi DEVELOPER_PASSWORD dan buat akun developer (make user-add)')

  test('login gagal tampil di log, filter, rincian, export', async ({ page, request }) => {
    const ghost = `zz-e2e-${Date.now()}`
    const bad = await request.post('/api/auth/login', { data: { username: ghost, password: 'salah-sekali' } })
    expect(bad.status()).toBe(401)

    await login(page, 'developer', DEVELOPER_PASSWORD)
    await page.goto('/activity')
    await expect(page.getByRole('heading', { name: 'Log aktivitas' })).toBeVisible()
    await expect(
      page
        .getByRole('navigation', { name: 'Bagian pengaturan' })
        .getByRole('link', { name: 'Log aktivitas' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: /^Login gagal: / })).toBeVisible()

    await page.getByRole('button', { name: 'Login gagal', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Cari nama, username, IP, atau kode' }).fill(ghost)
    const table = page.getByRole('table', { name: 'Log aktivitas' })
    const row = table.locator('tbody tr').filter({ hasText: ghost })
    await expect(row).toHaveCount(1, { timeout: 15_000 })
    await expect(row).toContainText('Percobaan masuk gagal')
    await expect(row).toContainText('Username tidak terdaftar')
    await expect(table.locator('tbody tr')).toHaveCount(1)

    await row.getByRole('button', { name: 'Lihat rincian' }).click()
    await expect(table.getByText('Kode aksi')).toBeVisible()
    await expect(table.getByText('login_failed', { exact: true })).toBeVisible()

    const xlsx = await page.request.get(s(`/api/activity?period=today&kind=failed&q=${ghost}&format=xlsx`))
    expect(xlsx.status()).toBe(200)
    expect(xlsx.headers()['content-disposition']).toMatch(/log-aktivitas-\d{4}-\d{2}-\d{2}\.xlsx/)

    await page
      .getByRole('searchbox', { name: 'Cari nama, username, IP, atau kode' })
      .fill(`${ghost}-tidak-ada`)
    await expect(page.getByText('Tidak ada aktivitas yang cocok')).toBeVisible()
    await page.getByRole('button', { name: 'Hapus filter' }).click()
    await expect(page.getByRole('button', { name: 'Semua', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(table.locator('tbody tr').first()).toBeVisible()
  })
})
